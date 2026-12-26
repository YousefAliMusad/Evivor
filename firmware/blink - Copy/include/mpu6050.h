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

bool mpu6050_init(i2c_inst_t *i2c, uint8_t address);
bool mpu6050_data_ready(i2c_inst_t *i2c, uint8_t address);
bool mpu6050_read_sample(i2c_inst_t *i2c, uint8_t address, mpu6050_sample_t *sample);

#endif /* EVIVOR_MPU6050_H */
