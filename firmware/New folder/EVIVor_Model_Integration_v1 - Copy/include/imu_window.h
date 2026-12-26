#ifndef EVIVOR_IMU_WINDOW_H
#define EVIVOR_IMU_WINDOW_H

#include <stdbool.h>
#include <stddef.h>
#include "evivor_config.h"

typedef struct {
    float values[EVIVOR_WINDOW_SAMPLES][EVIVOR_WINDOW_CHANNELS];
    size_t next_write;
    size_t count;
    size_t samples_since_emit;
} imu_window_t;

void imu_window_init(imu_window_t *window);
void imu_window_push(imu_window_t *window, const float sample[EVIVOR_WINDOW_CHANNELS]);
bool imu_window_copy_normalized(const imu_window_t *window, float *output,
                                size_t output_count);

#endif /* EVIVOR_IMU_WINDOW_H */
