#ifndef EVIVOR_MPU6050_H
#define EVIVOR_MPU6050_H

#include <stdbool.h>
#include <stdint.h>
#include "hardware/i2c.h"
#include "evivor_config.h"

typedef struct {
    float ax_g;
    float ay_g;
    float az_g;
    float gx_dps;
    float gy_dps;
    float gz_dps;
} mpu6050_sample_t;

typedef enum {
    MPU6050_READ_ERROR = -1,
    MPU6050_NO_DATA = 0,
    MPU6050_SAMPLE_READY = 1
} mpu6050_read_status_t;

bool mpu6050_init(i2c_inst_t *i2c, uint8_t address);
mpu6050_read_status_t mpu6050_poll_sample(i2c_inst_t *i2c, uint8_t address,
                                        mpu6050_sample_t *sample);
bool mpu6050_read_sample(i2c_inst_t *i2c, uint8_t address, mpu6050_sample_t *sample);

#endif /* EVIVOR_MPU6050_H */
