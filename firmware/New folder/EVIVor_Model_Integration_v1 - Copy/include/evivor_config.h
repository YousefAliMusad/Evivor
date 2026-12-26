#ifndef EVIVOR_CONFIG_H
#define EVIVOR_CONFIG_H

/* Raspberry Pi Pico 2 W defaults. Change these only to match your wiring. */
#define EVIVOR_I2C_PORT          i2c0
#define EVIVOR_I2C_SDA_PIN       4u   /* GP4, physical pin 6 */
#define EVIVOR_I2C_SCL_PIN       5u   /* GP5, physical pin 7 */
#define EVIVOR_I2C_BAUDRATE      400000u

#define EVIVOR_MPU6050_ADDRESS   0x68u /* AD0 tied to GND */
#define EVIVOR_MAX30102_ADDRESS  0x57u
#define EVIVOR_DS18B20_PIN       15u  /* GP15, physical pin 20 */

#define EVIVOR_IMU_SAMPLE_HZ     200u
#define EVIVOR_IMU_PERIOD_US     (1000000u / EVIVOR_IMU_SAMPLE_HZ)
#define EVIVOR_MODEL_SAMPLE_HZ   50u
#define EVIVOR_DECIMATION_FACTOR (EVIVOR_IMU_SAMPLE_HZ / EVIVOR_MODEL_SAMPLE_HZ)
#define EVIVOR_I2C_TIMEOUT_US    1000u
#define EVIVOR_IMU_RETRY_US      1000000u
#define EVIVOR_IMU_POLL_US       1000u
#define EVIVOR_IMU_GAP_US        (3u * EVIVOR_IMU_PERIOD_US / 2u)
#define EVIVOR_WINDOW_SAMPLES    100u /* 2 seconds at 50 Hz */
#define EVIVOR_WINDOW_CHANNELS   6u   /* ax, ay, az, gx, gy, gz */
#define EVIVOR_WINDOW_STRIDE     25u  /* update every 0.5 seconds after first full window */

#define EVIVOR_MPU_ACCEL_RANGE_G 16.0f
#define EVIVOR_MPU_GYRO_RANGE_DPS 2000.0f

/*
 * DLPF_CFG=3 (~44 Hz accel / ~42 Hz gyro at the 1 kHz base rate) stays enabled.
 * It is an ADDITIONAL hardware filter and is not part of the recorded training
 * pipeline, which applied only the exported 20 Hz Butterworth low-pass.
 */

/*
 * CNN normalization exported from the training notebook.
 * It is valid ONLY when live samples are expressed in the same units,
 * channel order, axis signs, and mounting orientation as the training data:
 * ax/ay/az in g, gx/gy/gz in degrees/second.
 */
static const float EVIVOR_CNN_MEAN[EVIVOR_WINDOW_CHANNELS] = {
    0.005250849295407534f, -0.8622376322746277f, -0.1442510187625885f,
    -0.6488369703292847f, 2.306581974029541f, -0.3095928728580475f
};

static const float EVIVOR_CNN_STD[EVIVOR_WINDOW_CHANNELS] = {
    0.32679998874664307f, 0.5369825959205627f, 0.42019134759902954f,
    43.0513801574707f, 33.0463752746582f, 27.806941986083984f
};

#endif /* EVIVOR_CONFIG_H */
