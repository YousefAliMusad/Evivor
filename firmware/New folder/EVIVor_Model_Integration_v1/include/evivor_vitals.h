#ifndef EVIVOR_VITALS_H
#define EVIVOR_VITALS_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

/*
 * Reflective-pulse vitals estimation for the MAX30102 (red + IR photoplethysmography).
 *
 * The MAX30102 is configured for SpO2 mode at 100 samples/s with 4-sample FIFO
 * averaging, so each sample delivered here is one 25 Hz (red, IR) pair.
 *
 * Heart rate comes from peak detection on the band-limited IR waveform.
 * SpO2 is a ratio-of-ratios ESTIMATE:
 *
 *     R     = (AC_red / DC_red) / (AC_ir / DC_ir)
 *     SpO2  = 110 - 25 * R
 *
 * Both outputs are gated by signal-quality checks (DC level / finger contact,
 * perfusion index, peak count, interval regularity, red/IR correlation and a
 * plausible R range). Whenever a gate fails the value is reported as invalid
 * and must NOT be displayed or uploaded as a real measurement.
 *
 * IMPORTANT: this is a demo estimator without clinical calibration. It has
 * only been exercised against synthetic waveforms on a host; real-sensor
 * accuracy is unverified.
 */

#define EVIVOR_VITALS_SAMPLE_HZ     25u
#define EVIVOR_VITALS_WINDOW        200u   /* 8 s analysis window */
#define EVIVOR_VITALS_EVAL_STEP     25u    /* re-evaluate every 1 s */

/* Bit mask explaining why a window was rejected. Zero means accepted. */
enum {
    EVIVOR_VQ_WARMUP           = 1u << 0, /* fewer than WINDOW samples seen */
    EVIVOR_VQ_DC_RANGE         = 1u << 1, /* no finger contact or saturated ADC */
    EVIVOR_VQ_PERFUSION_RANGE  = 1u << 2, /* IR AC amplitude implausible */
    EVIVOR_VQ_PULSE            = 1u << 3, /* too few / out-of-range beats */
    EVIVOR_VQ_IRREGULAR        = 1u << 4, /* beat intervals too irregular */
    EVIVOR_VQ_RED_WEAK         = 1u << 5, /* red AC amplitude implausible */
    EVIVOR_VQ_UNCORRELATED     = 1u << 6, /* red and IR pulses do not agree */
    EVIVOR_VQ_RATIO_RANGE      = 1u << 7, /* R outside accepted range */
};

typedef struct {
    bool hr_valid;
    int hr_bpm;                 /* 0 when invalid */
    bool spo2_valid;
    int spo2_percent;           /* 0 when invalid */
    float perfusion_index;      /* AC_ir / DC_ir (RMS-based), 0 when not computed */
    float ratio_r;              /* ratio of ratios, 0 when not computed */
    float hr_quality;           /* 1.0 = perfectly regular beats, 0 = rejected */
    uint32_t reject_reasons;    /* bit mask of EVIVOR_VQ_* */
    bool evaluated;             /* false until a full window has been analysed */
} evivor_vitals_result_t;

typedef struct {
    uint32_t red;
    uint32_t ir;
} evivor_vitals_sample_t;

typedef struct {
    evivor_vitals_sample_t window[EVIVOR_VITALS_WINDOW];
    size_t write_index;
    size_t count;
    size_t since_analysis;
    uint64_t samples_seen;
    float ir_ac[EVIVOR_VITALS_WINDOW];   /* scratch: mean/trend-removed IR */
    float red_ac[EVIVOR_VITALS_WINDOW];  /* scratch: mean/trend-removed red */
    float ir_smooth[EVIVOR_VITALS_WINDOW]; /* scratch: lightly smoothed IR */
    evivor_vitals_result_t result;
} evivor_vitals_t;

void evivor_vitals_init(evivor_vitals_t *v);

/*
 * Add one 25 Hz sample. Returns true when the sample completed a full window
 * (the caller should then read v->result). `evaluated` may be NULL; when
 * non-NULL it is set to true whenever a new analysis was run on this sample.
 * Samples with both channels equal to zero (FIFO placeholder) are ignored.
 */
bool evivor_vitals_push(evivor_vitals_t *v, uint32_t red, uint32_t ir, bool *evaluated);

/* Analyse the buffered window immediately, updating v->result. */
void evivor_vitals_analyze(evivor_vitals_t *v);

#endif /* EVIVOR_VITALS_H */
