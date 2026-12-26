#include <stdbool.h>
#include <stdio.h>

#include "pico/stdlib.h"
#include "hardware/i2c.h"

#include "evivor_config.h"
#include "ds18b20.h"
#include "imu_window.h"
#include "evivor_inference.h"
#include "max30102.h"
#include "mpu6050.h"

static void init_i2c_bus(void) {
    i2c_init(EVIVOR_I2C_PORT, EVIVOR_I2C_BAUDRATE);
    gpio_set_function(EVIVOR_I2C_SDA_PIN, GPIO_FUNC_I2C);
    gpio_set_function(EVIVOR_I2C_SCL_PIN, GPIO_FUNC_I2C);
    gpio_pull_up(EVIVOR_I2C_SDA_PIN);
    gpio_pull_up(EVIVOR_I2C_SCL_PIN);
}

int main(void) {
    stdio_init_all();
    sleep_ms(1800); /* allow the USB serial terminal to enumerate */

    printf("\nEVIVor firmware starter - Pico 2 W / RP2350\n");
    printf("IMU sampling target: %u Hz; window: %u samples (%u channels)\n",
           EVIVOR_IMU_SAMPLE_HZ, EVIVOR_WINDOW_SAMPLES, EVIVOR_WINDOW_CHANNELS);

    const evivor_inference_status_t model_status = evivor_inference_init();
    printf("ML model: %s | tensor arena used=%lu bytes | reason=%s\n",
           model_status == EVIVOR_INFERENCE_OK ? "READY" : "INIT FAILED",
           (unsigned long)evivor_inference_arena_used_bytes(),
           evivor_inference_last_error());

    init_i2c_bus();

    bool imu_ok = mpu6050_init(EVIVOR_I2C_PORT, EVIVOR_MPU6050_ADDRESS);
    bool ppg_ok = max30102_init(EVIVOR_I2C_PORT, EVIVOR_MAX30102_ADDRESS);
    ds18b20_init(EVIVOR_DS18B20_PIN);
    bool temperature_conversion_active = ds18b20_start_conversion(EVIVOR_DS18B20_PIN);
    absolute_time_t temperature_conversion_started = get_absolute_time();

    printf("MPU6050: %s (I2C 0x%02X)\n", imu_ok ? "READY" : "NOT DETECTED", EVIVOR_MPU6050_ADDRESS);
    printf("MAX30102: %s (I2C 0x%02X)\n", ppg_ok ? "READY" : "NOT DETECTED", EVIVOR_MAX30102_ADDRESS);
    printf("DS18B20: %s (GP%u; external 4.7k pull-up required)\n",
           temperature_conversion_active ? "CONVERSION STARTED" : "NOT DETECTED",
           EVIVOR_DS18B20_PIN);
    printf("TFLite Micro: %s\n\n",
           model_status == EVIVOR_INFERENCE_OK ? "READY" : "UNAVAILABLE");

    imu_window_t window;
    imu_window_init(&window);

    max30102_sample_t ppg_samples[8];
    float normalized_window[EVIVOR_WINDOW_SAMPLES * EVIVOR_WINDOW_CHANNELS];
    float last_temperature_c = 0.0f;
    bool temperature_valid = false;

    absolute_time_t next_imu_sample = get_absolute_time();
    absolute_time_t next_status_print = delayed_by_ms(get_absolute_time(), 2000);
    uint32_t total_imu_samples = 0;
    uint32_t i2c_read_errors = 0;
    uint32_t windows_emitted = 0;
    uint32_t ppg_samples_seen = 0;
    uint32_t latest_red = 0;
    uint32_t latest_ir = 0;

    while (true) {
        next_imu_sample = delayed_by_us(next_imu_sample, EVIVOR_IMU_PERIOD_US);
        sleep_until(next_imu_sample);
        absolute_time_t now = get_absolute_time();

        if (imu_ok && mpu6050_data_ready(EVIVOR_I2C_PORT, EVIVOR_MPU6050_ADDRESS)) {
            mpu6050_sample_t sample;
            if (mpu6050_read_sample(EVIVOR_I2C_PORT, EVIVOR_MPU6050_ADDRESS, &sample)) {
                const float channels[EVIVOR_WINDOW_CHANNELS] = {
                    sample.ax_g, sample.ay_g, sample.az_g,
                    sample.gx_dps, sample.gy_dps, sample.gz_dps
                };
                imu_window_push(&window, channels);
                total_imu_samples++;

                if (window.count == EVIVOR_WINDOW_SAMPLES &&
                    window.samples_since_emit >= EVIVOR_WINDOW_STRIDE) {
                    window.samples_since_emit = 0;
                    if (imu_window_copy_normalized(&window, normalized_window,
                                                   EVIVOR_WINDOW_SAMPLES * EVIVOR_WINDOW_CHANNELS)) {
                        evivor_inference_result_t inference_result = {0};
                        evivor_inference_status_t status =
                            evivor_inference_run_normalized(
                                normalized_window,
                                EVIVOR_WINDOW_SAMPLES * EVIVOR_WINDOW_CHANNELS,
                                &inference_result);
                        windows_emitted++;
                        if (status == EVIVOR_INFERENCE_OK) {
                            printf("ML window #%lu | output_q=%d | P(Fall)=%.4f | decision=%s\n",
                                   (unsigned long)windows_emitted,
                                   (int)inference_result.output_int8,
                                   inference_result.fall_probability,
                                   inference_result.is_fall ? "FALL_CANDIDATE" : "NORMAL");
                        } else {
                            printf("ML inference error: %d\n", (int)status);
                        }
                    }
                }
            } else {
                i2c_read_errors++;
            }
        }

        if (ppg_ok) {
            int count = max30102_read_fifo(EVIVOR_I2C_PORT, EVIVOR_MAX30102_ADDRESS,
                                           ppg_samples, sizeof(ppg_samples) / sizeof(ppg_samples[0]));
            if (count > 0) {
                ppg_samples_seen += (uint32_t)count;
                latest_red = ppg_samples[count - 1].red;
                latest_ir = ppg_samples[count - 1].ir;
            } else if (count < 0) {
                i2c_read_errors++;
            }
        }

        if (temperature_conversion_active &&
            absolute_time_diff_us(temperature_conversion_started, now) >= 750000) {
            float reading = 0.0f;
            if (ds18b20_read_temperature_c(EVIVOR_DS18B20_PIN, &reading)) {
                last_temperature_c = reading;
                temperature_valid = true;
            }
            temperature_conversion_active = ds18b20_start_conversion(EVIVOR_DS18B20_PIN);
            temperature_conversion_started = now;
        } else if (!temperature_conversion_active &&
                   absolute_time_diff_us(temperature_conversion_started, now) >= 1000000) {
            temperature_conversion_active = ds18b20_start_conversion(EVIVOR_DS18B20_PIN);
            temperature_conversion_started = now;
        }

        if (absolute_time_diff_us(now, next_status_print) <= 0) {
            printf("Status: IMU=%s samples=%lu windows=%lu | MAX30102=%s FIFO samples=%lu",
                   imu_ok ? "OK" : "OFFLINE",
                   (unsigned long)total_imu_samples,
                   (unsigned long)windows_emitted,
                   ppg_ok ? "OK" : "OFFLINE",
                   (unsigned long)ppg_samples_seen);
            if (ppg_ok) printf(" red=%lu ir=%lu", (unsigned long)latest_red, (unsigned long)latest_ir);
            if (temperature_valid) printf(" | DS18B20=%.2f C", last_temperature_c);
            else printf(" | DS18B20=WAIT/ERROR");
            printf(" | I2C errors=%lu\n", (unsigned long)i2c_read_errors);
            next_status_print = delayed_by_ms(now, 2000);
        }

        /* Do not run catch-up bursts if the loop was delayed. */
        if (absolute_time_diff_us(now, next_imu_sample) < -(int64_t)EVIVOR_IMU_PERIOD_US) {
            next_imu_sample = now;
        }
    }
}
