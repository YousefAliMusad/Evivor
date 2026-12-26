#include "imu_window.h"

#include <string.h>

void imu_window_init(imu_window_t *window) {
    if (window != NULL) memset(window, 0, sizeof(*window));
}

void imu_window_push(imu_window_t *window, const float sample[EVIVOR_WINDOW_CHANNELS]) {
    if (window == NULL || sample == NULL) return;
    for (size_t channel = 0; channel < EVIVOR_WINDOW_CHANNELS; ++channel) {
        window->values[window->next_write][channel] = sample[channel];
    }
    window->next_write = (window->next_write + 1u) % EVIVOR_WINDOW_SAMPLES;

    if (window->count < EVIVOR_WINDOW_SAMPLES) {
        window->count++;
        /* Make the first complete window available immediately (at sample 100). */
        if (window->count == EVIVOR_WINDOW_SAMPLES) {
            window->samples_since_emit = EVIVOR_WINDOW_STRIDE;
        }
    } else {
        /* After the first emission, main resets this counter and each new
         * sample advances the sliding window by one. */
        window->samples_since_emit++;
    }
}

bool imu_window_copy_normalized(const imu_window_t *window, float *output,
                                size_t output_count) {
    const size_t required = EVIVOR_WINDOW_SAMPLES * EVIVOR_WINDOW_CHANNELS;
    if (window == NULL || output == NULL || window->count < EVIVOR_WINDOW_SAMPLES ||
        output_count < required) return false;

    /* next_write points at the oldest sample once the ring is full. */
    for (size_t row = 0; row < EVIVOR_WINDOW_SAMPLES; ++row) {
        size_t source_row = (window->next_write + row) % EVIVOR_WINDOW_SAMPLES;
        for (size_t channel = 0; channel < EVIVOR_WINDOW_CHANNELS; ++channel) {
            float raw = window->values[source_row][channel];
            output[row * EVIVOR_WINDOW_CHANNELS + channel] =
                (raw - EVIVOR_CNN_MEAN[channel]) / EVIVOR_CNN_STD[channel];
        }
    }
    return true;
}
