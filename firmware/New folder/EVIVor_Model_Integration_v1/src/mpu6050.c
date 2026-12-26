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

_Static_assert(1000u % EVIVOR_IMU_SAMPLE_HZ == 0u, "MPU sample rate must divide 1 kHz");
_Static_assert(1000u / EVIVOR_IMU_SAMPLE_HZ <= 256u, "MPU sample divider exceeds register");

static bool write_reg(i2c_inst_t *i2c, uint8_t address, uint8_t reg, uint8_t value) {
    uint8_t data[2] = {reg, value};
    return i2c_write_timeout_us(i2c, address, data, sizeof(data), false,
                                EVIVOR_I2C_TIMEOUT_US) == (int)sizeof(data);
}

static bool read_regs(i2c_inst_t *i2c, uint8_t address, uint8_t reg, uint8_t *data, size_t length) {
    if (i2c_write_timeout_us(i2c, address, &reg, 1, true, EVIVOR_I2C_TIMEOUT_US) != 1) return false;
    return i2c_read_timeout_us(i2c, address, data, length, false,
                               EVIVOR_I2C_TIMEOUT_US) == (int)length;
}

static int16_t be_i16(const uint8_t *p) {
    return (int16_t)(((uint16_t)p[0] << 8) | p[1]);
}

bool mpu6050_init(i2c_inst_t *i2c, uint8_t address) {
    uint8_t who = 0;
    if (!read_regs(i2c, address, MPU6050_REG_WHO_AM_I, &who, 1)) return false;
    if ((who & 0x7Eu) != 0x68u) return false;

    if (!write_reg(i2c, address, MPU6050_REG_PWR_MGMT_1, 0x01u)) return false;
    sleep_ms(100);

    const uint8_t divider = (uint8_t)(1000u / EVIVOR_IMU_SAMPLE_HZ - 1u);
    if (!write_reg(i2c, address, MPU6050_REG_CONFIG, 0x03u)) return false;
    if (!write_reg(i2c, address, MPU6050_REG_SMPLRT_DIV, divider)) return false;
    if (!write_reg(i2c, address, MPU6050_REG_GYRO_CONFIG, 0x18u)) return false;
    if (!write_reg(i2c, address, MPU6050_REG_ACCEL_CONFIG, 0x18u)) return false;

    uint8_t configuration[4];
    if (!read_regs(i2c, address, MPU6050_REG_SMPLRT_DIV, configuration, sizeof(configuration))) return false;
    if (configuration[0] != divider || configuration[1] != 0x03u ||
        configuration[2] != 0x18u || configuration[3] != 0x18u) return false;
    uint8_t power = 0;
    if (!read_regs(i2c, address, MPU6050_REG_PWR_MGMT_1, &power, 1) || power != 0x01u) return false;

    uint8_t status = 0;
    return read_regs(i2c, address, MPU6050_REG_INT_STATUS, &status, 1);
}

mpu6050_read_status_t mpu6050_poll_sample(i2c_inst_t *i2c, uint8_t address,
                                        mpu6050_sample_t *sample) {
    if (sample == NULL) return MPU6050_READ_ERROR;
    uint8_t status = 0;
    if (!read_regs(i2c, address, MPU6050_REG_INT_STATUS, &status, 1)) return MPU6050_READ_ERROR;
    if ((status & 0x01u) == 0) return MPU6050_NO_DATA;
    return mpu6050_read_sample(i2c, address, sample) ? MPU6050_SAMPLE_READY : MPU6050_READ_ERROR;
}

bool mpu6050_read_sample(i2c_inst_t *i2c, uint8_t address, mpu6050_sample_t *sample) {
    if (sample == NULL) return false;
    uint8_t raw[14];
    if (!read_regs(i2c, address, MPU6050_REG_ACCEL_XOUT_H, raw, sizeof(raw))) return false;

    const float accel_lsb_per_g = 2048.0f;
    const float gyro_lsb_per_dps = 16.4f;

    sample->ax_g = (float)be_i16(&raw[0]) / accel_lsb_per_g;
    sample->ay_g = (float)be_i16(&raw[2]) / accel_lsb_per_g;
    sample->az_g = (float)be_i16(&raw[4]) / accel_lsb_per_g;
    sample->gx_dps = (float)be_i16(&raw[8]) / gyro_lsb_per_dps;
    sample->gy_dps = (float)be_i16(&raw[10]) / gyro_lsb_per_dps;
    sample->gz_dps = (float)be_i16(&raw[12]) / gyro_lsb_per_dps;
    return true;
}
