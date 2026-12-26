#include "mpu6050.h"

#include <stdint.h>
#include <stddef.h>
#include "pico/stdlib.h"

#define MPU6050_REG_SMPLRT_DIV   0x19u
#define MPU6050_REG_CONFIG       0x1Au
#define MPU6050_REG_GYRO_CONFIG  0x1Bu
#define MPU6050_REG_ACCEL_CONFIG 0x1Cu
#define MPU6050_REG_INT_STATUS   0x3Au
#define MPU6050_REG_ACCEL_XOUT_H 0x3Bu
#define MPU6050_REG_PWR_MGMT_1   0x6Bu
#define MPU6050_REG_WHO_AM_I     0x75u

static bool write_reg(i2c_inst_t *i2c, uint8_t address, uint8_t reg, uint8_t value) {
    uint8_t data[2] = {reg, value};
    return i2c_write_blocking(i2c, address, data, sizeof(data), false) == (int)sizeof(data);
}

static bool read_regs(i2c_inst_t *i2c, uint8_t address, uint8_t reg, uint8_t *data, size_t length) {
    if (i2c_write_blocking(i2c, address, &reg, 1, true) != 1) return false;
    return i2c_read_blocking(i2c, address, data, length, false) == (int)length;
}

static int16_t be_i16(const uint8_t *p) {
    return (int16_t)(((uint16_t)p[0] << 8) | p[1]);
}

bool mpu6050_init(i2c_inst_t *i2c, uint8_t address) {
    uint8_t who = 0;
    if (!read_regs(i2c, address, MPU6050_REG_WHO_AM_I, &who, 1)) return false;
    if ((who & 0x7Eu) != 0x68u) return false;

    /* Wake device; use X-gyro PLL for a more stable clock. */
    if (!write_reg(i2c, address, MPU6050_REG_PWR_MGMT_1, 0x01u)) return false;
    sleep_ms(100);

    /* DLPF_CFG=3 gives a 1 kHz internal sample base; divider 19 -> 50 Hz. */
    if (!write_reg(i2c, address, MPU6050_REG_CONFIG, 0x03u)) return false;
    if (!write_reg(i2c, address, MPU6050_REG_SMPLRT_DIV, 19u)) return false;

    /* ±2000 degrees/s and ±16 g, matching the SisFall physical ranges. */
    if (!write_reg(i2c, address, MPU6050_REG_GYRO_CONFIG, 0x18u)) return false;
    if (!write_reg(i2c, address, MPU6050_REG_ACCEL_CONFIG, 0x18u)) return false;

    /* Clear pending interrupt status. */
    uint8_t status = 0;
    (void)read_regs(i2c, address, MPU6050_REG_INT_STATUS, &status, 1);
    return true;
}

bool mpu6050_data_ready(i2c_inst_t *i2c, uint8_t address) {
    uint8_t status = 0;
    if (!read_regs(i2c, address, MPU6050_REG_INT_STATUS, &status, 1)) return false;
    return (status & 0x01u) != 0;
}

bool mpu6050_read_sample(i2c_inst_t *i2c, uint8_t address, mpu6050_sample_t *sample) {
    if (sample == NULL) return false;
    uint8_t raw[14];
    if (!read_regs(i2c, address, MPU6050_REG_ACCEL_XOUT_H, raw, sizeof(raw))) return false;

    const float accel_lsb_per_g = 2048.0f; /* ±16 g */
    const float gyro_lsb_per_dps = 16.4f;   /* ±2000 deg/s */

    sample->ax_g = (float)be_i16(&raw[0]) / accel_lsb_per_g;
    sample->ay_g = (float)be_i16(&raw[2]) / accel_lsb_per_g;
    sample->az_g = (float)be_i16(&raw[4]) / accel_lsb_per_g;
    /* raw[6..7] is the on-chip temperature and is not part of the model. */
    sample->gx_dps = (float)be_i16(&raw[8]) / gyro_lsb_per_dps;
    sample->gy_dps = (float)be_i16(&raw[10]) / gyro_lsb_per_dps;
    sample->gz_dps = (float)be_i16(&raw[12]) / gyro_lsb_per_dps;
    return true;
}
