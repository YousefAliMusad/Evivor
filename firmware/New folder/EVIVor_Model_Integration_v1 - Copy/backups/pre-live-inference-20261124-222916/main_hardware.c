#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>

#include "pico/stdlib.h"
#include "pico/critical_section.h"
#include "pico/multicore.h"
#include "hardware/i2c.h"

#include "evivor_config.h"
#include "evivor_inference.h"
#include "mpu6050.h"

typedef struct {
    bool online;
    bool sample_valid;
    uint32_t samples;
    uint32_t not_ready;
    uint32_t read_errors;
    uint32_t init_errors;
    uint32_t missed_periods;
    uint64_t last_sample_us;
    mpu6050_sample_t latest;
} imu_status_t;

static critical_section_t status_lock;
static imu_status_t sensor_status;
static imu_status_t published_status;
static uint64_t next_sample_us;
static uint64_t retry_us;

static void publish_status(void) {
    critical_section_enter_blocking(&status_lock);
    published_status = sensor_status;
    critical_section_exit(&status_lock);
}

static void sample_tick(uint64_t now_us) {
    if (!sensor_status.online) {
        if (now_us < retry_us) return;
        if (!mpu6050_init(EVIVOR_I2C_PORT, EVIVOR_MPU6050_ADDRESS)) {
            sensor_status.init_errors++;
            retry_us = time_us_64() + EVIVOR_IMU_RETRY_US;
        } else {
            sensor_status.online = true;
            next_sample_us = time_us_64() + EVIVOR_IMU_PERIOD_US;
        }
        publish_status();
        return;
    }
    if (now_us < next_sample_us) return;

    const uint64_t missed = (now_us - next_sample_us) / EVIVOR_IMU_PERIOD_US;
    sensor_status.missed_periods += (uint32_t)missed;
    next_sample_us += (missed + 1u) * EVIVOR_IMU_PERIOD_US;

    mpu6050_sample_t sample;
    const mpu6050_read_status_t read_status =
        mpu6050_poll_sample(EVIVOR_I2C_PORT, EVIVOR_MPU6050_ADDRESS, &sample);
    if (read_status == MPU6050_SAMPLE_READY) {
        sensor_status.latest = sample;
        sensor_status.sample_valid = true;
        sensor_status.last_sample_us = time_us_64();
        sensor_status.samples++;
    } else if (read_status == MPU6050_NO_DATA) {
        sensor_status.not_ready++;
    } else {
        sensor_status.online = false;
        sensor_status.sample_valid = false;
        sensor_status.read_errors++;
        retry_us = time_us_64() + EVIVOR_IMU_RETRY_US;
    }
    publish_status();
}

static void acquire_imu(void) {
    i2c_init(EVIVOR_I2C_PORT, EVIVOR_I2C_BAUDRATE);
    gpio_set_function(EVIVOR_I2C_SDA_PIN, GPIO_FUNC_I2C);
    gpio_set_function(EVIVOR_I2C_SCL_PIN, GPIO_FUNC_I2C);
    gpio_pull_up(EVIVOR_I2C_SDA_PIN);
    gpio_pull_up(EVIVOR_I2C_SCL_PIN);
    while (true) {
        sample_tick(time_us_64());
        tight_loop_contents();
    }
}

int main(void) {
    stdio_init_all();
    sleep_ms(1800);
    printf("\nEVIVor MPU6050 acquisition - Pico 2 W / RP2350\n");
    printf("Acquisition target=%u Hz | model input=%u Hz, %ux%u\n",
           EVIVOR_IMU_SAMPLE_HZ, EVIVOR_MODEL_SAMPLE_HZ,
           EVIVOR_WINDOW_SAMPLES, EVIVOR_WINDOW_CHANNELS);

    const evivor_inference_status_t model_status = evivor_inference_init();
    printf("ML model: %s | arena=%lu bytes | reason=%s\n",
           model_status == EVIVOR_INFERENCE_OK ? "READY" : "INIT FAILED",
           (unsigned long)evivor_inference_arena_used_bytes(),
           evivor_inference_last_error());
    printf("LIVE_INFERENCE_BLOCKED | missing exact training SOS coefficients, "
           "initialization/reset policy, decimation phase, and verified axis/mounting contract\n");
    printf("Raw diagnostic values only: g and degrees/s, sensor-native axes; "
           "existing hardware DLPF_CFG=3 is NOT the training Butterworth filter.\n");

    critical_section_init(&status_lock);
    multicore_launch_core1(acquire_imu);

    while (true) {
        sleep_ms(2000);
        imu_status_t status;
        critical_section_enter_blocking(&status_lock);
        status = published_status;
        critical_section_exit(&status_lock);
        printf("IMU=%s | samples=%lu no_data=%lu missed_periods=%lu "
               "read_errors=%lu init_errors=%lu | classification=BLOCKED",
               status.online ? "ONLINE" : "OFFLINE",
               (unsigned long)status.samples, (unsigned long)status.not_ready,
               (unsigned long)status.missed_periods, (unsigned long)status.read_errors,
               (unsigned long)status.init_errors);
        if (status.sample_valid) {
            const uint64_t age_us = time_us_64() - status.last_sample_us;
            printf(" | sample_age_us=%llu | sensor [ax,ay,az,gx,gy,gz]="
                   "[%.4f,%.4f,%.4f,%.3f,%.3f,%.3f]",
                   (unsigned long long)age_us,
                   status.latest.ax_g, status.latest.ay_g, status.latest.az_g,
                   status.latest.gx_dps, status.latest.gy_dps, status.latest.gz_dps);
        }
        printf("\n");
    }
}
