#ifndef EVIVOR_PREPROCESS_H
#define EVIVOR_PREPROCESS_H

#include <stdbool.h>
#include <stdint.h>

#include "evivor_config.h"

#define EVIVOR_SOS_SECTIONS 2u

typedef struct {
    double state[EVIVOR_WINDOW_CHANNELS][EVIVOR_SOS_SECTIONS][2];
    double zi_unit[EVIVOR_SOS_SECTIONS][2];
    bool primed;
    uint8_t decimation_phase;
} evivor_preprocess_t;

/* Clears filter state and decimation phase; the next sample re-primes the
 * state from that sample exactly as sosfilt_zi(sos) * x[0] in training. */
void evivor_preprocess_reset(evivor_preprocess_t *filter);

/* Filters one float32 physical-unit sample in double precision. out[] always
 * receives the float32 filtered value; the return value is true only when this
 * sample is retained by the decimation-by-4 phase (filtered[::4]). */
bool evivor_preprocess_push(evivor_preprocess_t *filter,
                            const float in[EVIVOR_WINDOW_CHANNELS],
                            float out[EVIVOR_WINDOW_CHANNELS]);

#endif /* EVIVOR_PREPROCESS_H */
