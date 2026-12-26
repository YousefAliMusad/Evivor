#include "evivor_vitals.h"

#include <math.h>
#include <string.h>

/*
 * Tunable demo thresholds. They are deliberately conservative: when the finger
 * is missing, moving or the signal is saturated, the window is rejected
 * instead of reporting a number. They are NOT clinically validated limits.
 */
#define VITALS_DC_IR_MIN          5000.0f    /* 18-bit counts; below = no contact */
#define VITALS_DC_RED_MIN         3000.0f
#define VITALS_DC_MAX             250000.0f  /* 18-bit full scale is 262143 */
#define VITALS_PI_IR_MIN          0.0015f    /* AC_ir RMS / DC_ir */
#define VITALS_PI_MAX             0.35f
#define VITALS_PI_RED_MIN         0.0010f    /* AC_red RMS / DC_red */
#define VITALS_CORRELATION_MIN    0.50f      /* red/IR AC waveform agreement */
#define VITALS_RATIO_MIN          0.40f      /* SpO2 = 100 % at R = 0.4 */
#define VITALS_RATIO_MAX          2.40f      /* SpO2 = 50 % at R = 2.4 */
#define VITALS_SPO2_INTERCEPT     110.0f
#define VITALS_SPO2_SLOPE         25.0f
#define VITALS_HR_MIN_BPM         30.0f
#define VITALS_HR_MAX_BPM         200.0f
#define VITALS_MIN_PEAKS          4u
#define VITALS_PEAK_MIN_DISTANCE  8u        /* 0.32 s -> at most ~187 bpm */
#define VITALS_MAX_PEAKS          32u
#define VITALS_MAX_DEVIATION      0.25f     /* allowed |interval - median| / median */
#define VITALS_PEAK_THRESHOLD     0.30f     /* fraction of half peak-to-peak */

static int round_positive(float value) {
    return (int)(value + 0.5f);
}

static void sort_u32(uint32_t *values, size_t count) {
    for (size_t i = 1; i < count; ++i) {
        uint32_t key = values[i];
        size_t j = i;
        while (j > 0 && values[j - 1] > key) {
            values[j] = values[j - 1];
            --j;
        }
        values[j] = key;
    }
}

void evivor_vitals_init(evivor_vitals_t *v) {
    if (v == NULL) return;
    memset(v, 0, sizeof(*v));
    v->result.reject_reasons = EVIVOR_VQ_WARMUP;
}

bool evivor_vitals_push(evivor_vitals_t *v, uint32_t red, uint32_t ir, bool *evaluated) {
    if (evaluated != NULL) *evaluated = false;
    if (v == NULL) return false;
    if (red == 0u && ir == 0u) return false; /* empty FIFO slot */

    v->window[v->write_index].red = red;
    v->window[v->write_index].ir = ir;
    v->write_index = (v->write_index + 1u) % EVIVOR_VITALS_WINDOW;
    if (v->count < EVIVOR_VITALS_WINDOW) v->count++;
    v->samples_seen++;
    v->since_analysis++;

    if (v->count < EVIVOR_VITALS_WINDOW) {
        v->result.evaluated = false;
        v->result.reject_reasons = EVIVOR_VQ_WARMUP;
        return false;
    }

    if (v->samples_seen == EVIVOR_VITALS_WINDOW ||
        v->since_analysis >= EVIVOR_VITALS_EVAL_STEP) {
        v->since_analysis = 0u;
        evivor_vitals_analyze(v);
        if (evaluated != NULL) *evaluated = true;
    }
    return true;
}

/* Fill ac[] with the mean- and linear-trend-removed channel. dc_out is the mean. */
static float detrend(const evivor_vitals_sample_t *window, size_t oldest, bool use_red,
                     float *ac, float *dc_out) {
    const size_t n = EVIVOR_VITALS_WINDOW;
    uint64_t sum = 0;
    for (size_t i = 0; i < n; ++i) {
        const evivor_vitals_sample_t *s = &window[(oldest + i) % n];
        sum += use_red ? s->red : s->ir;
    }
    const float dc = (float)((double)sum / (double)n);
    *dc_out = dc;

    const float center = 0.5f * (float)(n - 1u);
    float cross = 0.0f;
    float denom = 0.0f;
    for (size_t i = 0; i < n; ++i) {
        const evivor_vitals_sample_t *s = &window[(oldest + i) % n];
        const float x = (float)(use_red ? s->red : s->ir) - dc;
        const float t = (float)i - center;
        ac[i] = x;
        cross += t * x;
        denom += t * t;
    }
    const float slope = denom > 0.0f ? cross / denom : 0.0f;
    for (size_t i = 0; i < n; ++i) {
        const float t = (float)i - center;
        ac[i] -= slope * t;
    }
    return dc;
}

void evivor_vitals_analyze(evivor_vitals_t *v) {
    if (v == NULL) return;
    evivor_vitals_result_t *res = &v->result;
    memset(res, 0, sizeof(*res));
    res->evaluated = true;

    if (v->count < EVIVOR_VITALS_WINDOW) {
        res->reject_reasons = EVIVOR_VQ_WARMUP;
        return;
    }

    const size_t n = EVIVOR_VITALS_WINDOW;
    const size_t oldest = v->write_index; /* ring is full: this is the oldest slot */
    uint32_t reasons = 0u;

    float dc_ir = 0.0f;
    float dc_red = 0.0f;
    (void)detrend(v->window, oldest, false, v->ir_ac, &dc_ir);
    (void)detrend(v->window, oldest, true, v->red_ac, &dc_red);

    const bool dc_ok = dc_ir >= VITALS_DC_IR_MIN && dc_ir <= VITALS_DC_MAX &&
                       dc_red >= VITALS_DC_RED_MIN && dc_red <= VITALS_DC_MAX;
    if (!dc_ok) {
        res->reject_reasons = EVIVOR_VQ_DC_RANGE;
        return;
    }

    /* AC energy and red/IR cross-correlation of the detrended waveforms. */
    float sum_ir2 = 0.0f;
    float sum_red2 = 0.0f;
    float sum_cross = 0.0f;
    float max_ir = v->ir_ac[0];
    float min_ir = v->ir_ac[0];
    for (size_t i = 0; i < n; ++i) {
        const float ir = v->ir_ac[i];
        const float red = v->red_ac[i];
        sum_ir2 += ir * ir;
        sum_red2 += red * red;
        sum_cross += ir * red;
        if (ir > max_ir) max_ir = ir;
        if (ir < min_ir) min_ir = ir;
    }
    const float rms_ir = sqrtf(sum_ir2 / (float)n);
    const float rms_red = sqrtf(sum_red2 / (float)n);
    const float pi_ir = dc_ir > 0.0f ? rms_ir / dc_ir : 0.0f;
    const float pi_red = dc_red > 0.0f ? rms_red / dc_red : 0.0f;
    res->perfusion_index = pi_ir;

    if (pi_ir < VITALS_PI_IR_MIN || pi_ir > VITALS_PI_MAX) {
        res->reject_reasons = EVIVOR_VQ_PERFUSION_RANGE;
        return;
    }

    /* Light 3-tap smoothing only for peak picking (not for AC amplitude). */
    for (size_t i = 0; i < n; ++i) {
        if (i == 0u) {
            v->ir_smooth[i] = 0.5f * (v->ir_ac[i] + v->ir_ac[i + 1u]);
        } else if (i == n - 1u) {
            v->ir_smooth[i] = 0.5f * (v->ir_ac[i - 1u] + v->ir_ac[i]);
        } else {
            v->ir_smooth[i] = 0.25f * v->ir_ac[i - 1u] + 0.5f * v->ir_ac[i] +
                              0.25f * v->ir_ac[i + 1u];
        }
    }

    /* Peak detection with a refractory window; a larger peak replaces a
     * smaller candidate that falls inside the refractory period, which keeps
     * the dicrotic notch from being counted as a second beat. */
    const float half_range = 0.5f * (max_ir - min_ir);
    const float threshold = half_range * VITALS_PEAK_THRESHOLD;
    uint32_t peaks[VITALS_MAX_PEAKS];
    size_t peak_count = 0;
    for (size_t i = 1; i + 1u < n; ++i) {
        const float value = v->ir_smooth[i];
        if (value <= threshold) continue;
        if (!(value > v->ir_smooth[i - 1u] && value >= v->ir_smooth[i + 1u])) continue;
        if (peak_count > 0u && (i - peaks[peak_count - 1u]) < VITALS_PEAK_MIN_DISTANCE) {
            if (value > v->ir_smooth[peaks[peak_count - 1u]]) peaks[peak_count - 1u] = (uint32_t)i;
            continue;
        }
        if (peak_count < VITALS_MAX_PEAKS) peaks[peak_count++] = (uint32_t)i;
    }

    bool hr_ok = false;
    uint32_t hr_bpm = 0u;
    if (peak_count < VITALS_MIN_PEAKS) {
        reasons |= EVIVOR_VQ_PULSE;
    } else {
        uint32_t gaps[VITALS_MAX_PEAKS];
        size_t gap_count = 0;
        for (size_t i = 1; i < peak_count; ++i) gaps[gap_count++] = peaks[i] - peaks[i - 1u];
        uint32_t sorted[VITALS_MAX_PEAKS];
        memcpy(sorted, gaps, gap_count * sizeof(uint32_t));
        sort_u32(sorted, gap_count);
        const float median = (float)sorted[gap_count / 2u];

        const float bpm = (60.0f * (float)EVIVOR_VITALS_SAMPLE_HZ) / median;
        if (median <= 0.0f || bpm < VITALS_HR_MIN_BPM || bpm > VITALS_HR_MAX_BPM) {
            reasons |= EVIVOR_VQ_PULSE;
        } else {
            float worst = 0.0f;
            for (size_t i = 0; i < gap_count; ++i) {
                const float dev = fabsf((float)gaps[i] - median);
                if (dev > worst) worst = dev;
            }
            if (worst > median * VITALS_MAX_DEVIATION) {
                reasons |= EVIVOR_VQ_IRREGULAR;
            } else {
                hr_ok = true;
                hr_bpm = (uint32_t)round_positive(bpm);
                const float quality = 1.0f - worst / median;
                res->hr_quality = quality < 0.0f ? 0.0f : (quality > 1.0f ? 1.0f : quality);
            }
        }
    }

    /* SpO2: ratio of ratios, only when both channels carry a matching pulse. */
    bool spo2_ok = false;
    uint32_t spo2 = 0u;
    if (pi_red < VITALS_PI_RED_MIN || pi_red > VITALS_PI_MAX) {
        reasons |= EVIVOR_VQ_RED_WEAK;
    } else {
        const float denom = sqrtf(sum_ir2 * sum_red2);
        const float corr = denom > 0.0f ? sum_cross / denom : 0.0f;
        if (corr < VITALS_CORRELATION_MIN) {
            reasons |= EVIVOR_VQ_UNCORRELATED;
        } else {
            const float ratio = pi_red / pi_ir;
            if (ratio < VITALS_RATIO_MIN || ratio > VITALS_RATIO_MAX) {
                reasons |= EVIVOR_VQ_RATIO_RANGE;
            } else {
                const float estimate = VITALS_SPO2_INTERCEPT - VITALS_SPO2_SLOPE * ratio;
                const int rounded = round_positive(estimate);
                if (rounded < 50 || rounded > 100) {
                    reasons |= EVIVOR_VQ_RATIO_RANGE;
                } else {
                    res->ratio_r = ratio;
                    spo2 = (uint32_t)rounded;
                    spo2_ok = true;
                }
            }
        }
    }

    if (hr_ok) {
        res->hr_valid = true;
        res->hr_bpm = (int)hr_bpm;
    } else {
        res->hr_quality = 0.0f;
    }
    if (spo2_ok && hr_ok && reasons == 0u) {
        res->spo2_valid = true;
        res->spo2_percent = (int)spo2;
    } else if (!hr_ok) {
        /* Even when R is plausible, SpO2 without a trustworthy pulse is not reported. */
        res->spo2_valid = false;
        res->spo2_percent = 0;
        res->ratio_r = 0.0f;
    }
    res->reject_reasons = reasons;
}
