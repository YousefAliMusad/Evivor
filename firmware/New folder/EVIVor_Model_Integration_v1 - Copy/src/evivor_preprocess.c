#include "evivor_preprocess.h"

#include <stddef.h>
#include <string.h>

/*
 * Exported 4th-order Butterworth low-pass, 20 Hz at 200 Hz (two SOS sections,
 * a0 = 1). Identical to the training notebook values in
 * diagnostics/training_preprocessing/EVIVor_preprocessing_config.json.
 */
static const double kSos[EVIVOR_SOS_SECTIONS][6] = {
    {0.004824343357716228, 0.009648686715432456, 0.004824343357716228,
     1.0, -1.0485995763626117, 0.2961403575616696},
    {1.0, 2.0, 1.0,
     1.0, -1.3209134308194264, 0.6327387928852766},
};

_Static_assert(EVIVOR_SOS_SECTIONS == 2u, "Coefficient table expects two sections");
_Static_assert(EVIVOR_IMU_SAMPLE_HZ == 200u, "SOS coefficients are for a 200 Hz source rate");
_Static_assert(EVIVOR_MODEL_SAMPLE_HZ == 50u, "Model expects 50 Hz input");
_Static_assert(EVIVOR_DECIMATION_FACTOR == 4u, "Training decimation is fixed at 4");

static void unit_zi(uint8_t section, double zi[2]) {
    const double *b = kSos[section];
    const double *a = &kSos[section][3];
    /* scipy.signal.lfilter_zi for a 2nd-order section: solve (I - A^T) zi = B. */
    const double m00 = 1.0 + a[1];
    const double m01 = -1.0;
    const double m10 = a[2];
    const double m11 = 1.0;
    const double r0 = b[1] - a[1] * b[0];
    const double r1 = b[2] - a[2] * b[0];
    const double det = m00 * m11 - m01 * m10;
    zi[0] = (r0 * m11 - m01 * r1) / det;
    zi[1] = (m00 * r1 - r0 * m10) / det;
}

void evivor_preprocess_reset(evivor_preprocess_t *filter) {
    if (filter == NULL) return;
    memset(filter, 0, sizeof(*filter));
    for (uint8_t section = 0; section < EVIVOR_SOS_SECTIONS; ++section) {
        unit_zi(section, filter->zi_unit[section]);
    }
}

bool evivor_preprocess_push(evivor_preprocess_t *filter,
                            const float in[EVIVOR_WINDOW_CHANNELS],
                            float out[EVIVOR_WINDOW_CHANNELS]) {
    if (filter == NULL || in == NULL || out == NULL) return false;

    if (!filter->primed) {
        /* scipy.signal.sosfilt_zi(sos) is scaled per channel by x[0]; that same
         * x[0] is the first filtered sample, so the cascade starts at DC gain. */
        double scale = 1.0;
        for (uint8_t section = 0; section < EVIVOR_SOS_SECTIONS; ++section) {
            const double *b = kSos[section];
            const double *a = &kSos[section][3];
            for (size_t channel = 0; channel < EVIVOR_WINDOW_CHANNELS; ++channel) {
                const double x0 = (double)in[channel];
                filter->state[channel][section][0] = scale * filter->zi_unit[section][0] * x0;
                filter->state[channel][section][1] = scale * filter->zi_unit[section][1] * x0;
            }
            const double dc = (b[0] + b[1] + b[2]) / (a[0] + a[1] + a[2]);
            scale *= dc;
        }
        filter->primed = true;
    }

    for (size_t channel = 0; channel < EVIVOR_WINDOW_CHANNELS; ++channel) {
        double value = (double)in[channel];
        for (uint8_t section = 0; section < EVIVOR_SOS_SECTIONS; ++section) {
            const double *b = kSos[section];
            const double *a = &kSos[section][3];
            double *z = filter->state[channel][section];
            const double y = b[0] * value + z[0];
            z[0] = b[1] * value + z[1] - a[1] * y;
            z[1] = b[2] * value - a[2] * y;
            value = y;
        }
        out[channel] = (float)value;
    }

    const bool emit = filter->decimation_phase == 0u;
    filter->decimation_phase =
        (uint8_t)((filter->decimation_phase + 1u) % EVIVOR_DECIMATION_FACTOR);
    return emit;
}
