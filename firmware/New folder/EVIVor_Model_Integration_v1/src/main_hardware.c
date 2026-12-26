#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#include "pico/stdlib.h"
#include "pico/critical_section.h"
#include "pico/multicore.h"
#include "pico/rand.h"
#include "hardware/i2c.h"

#include "ds18b20.h"
#include "evivor_config.h"
#include "evivor_health.h"
#include "evivor_inference.h"
#include "evivor_preprocess.h"
#include "evivor_upload.h"
#include "evivor_wifi.h"
#include "imu_window.h"
#include "max30102.h"
#include "mpu6050.h"

_Static_assert(EVIVOR_WINDOW_SAMPLES * EVIVOR_WINDOW_CHANNELS == 600u,
               "Model input must stay 100x6");

typedef struct {
    bool online;
    bool sample_valid;
    uint32_t samples;
    uint32_t decimated;
    uint32_t windows_emitted;
    uint32_t gaps;
    uint32_t read_errors;
    uint32_t init_errors;
    uint64_t last_sample_us;
    mpu6050_sample_t latest;
} imu_status_t;

static critical_section_t shared_lock;
static imu_status_t sensor_status;
static imu_status_t published_status;
static float pending_window[EVIVOR_WINDOW_SAMPLES * EVIVOR_WINDOW_CHANNELS];
static uint32_t pending_sequence;
static uint32_t consumed_sequence;

static imu_window_t active_window;
static evivor_preprocess_t preprocess;
static uint64_t next_poll_us;
static uint64_t retry_us;
static uint64_t last_capture_us;

static evivor_health_t health_monitor;
static evivor_health_snapshot_t health_snapshot;
static evivor_upload_t uploader;

static void publish_status(void) {
    critical_section_enter_blocking(&shared_lock);
    published_status = sensor_status;
    critical_section_exit(&shared_lock);
}

static void emit_window(void) {
    active_window.samples_since_emit = 0;
    critical_section_enter_blocking(&shared_lock);
    if (imu_window_copy_normalized(&active_window, pending_window,
                                   EVIVOR_WINDOW_SAMPLES * EVIVOR_WINDOW_CHANNELS)) {
        pending_sequence++;
        sensor_status.windows_emitted++;
    }
    critical_section_exit(&shared_lock);
}

static void handle_sample(uint64_t now_us, const mpu6050_sample_t *sample) {
    if (last_capture_us != 0u && now_us - last_capture_us > EVIVOR_IMU_GAP_US) {
        /* Stream discontinuity: the old IIR state and decimation phase no
         * longer align with the resumed stream, so restart both from this
         * sample instead of continuing them across the gap. */
        imu_window_init(&active_window);
        evivor_preprocess_reset(&preprocess);
        sensor_status.gaps++;
    }
    last_capture_us = now_us;
    sensor_status.latest = *sample;
    sensor_status.sample_valid = true;
    sensor_status.last_sample_us = time_us_64();
    sensor_status.samples++;

    const float channels[EVIVOR_WINDOW_CHANNELS] = {
        sample->ax_g, sample->ay_g, sample->az_g,
        sample->gx_dps, sample->gy_dps, sample->gz_dps
    };
    float decimated[EVIVOR_WINDOW_CHANNELS];
    if (!evivor_preprocess_push(&preprocess, channels, decimated)) return;
    sensor_status.decimated++;

    imu_window_push(&active_window, decimated);
    if (active_window.count == EVIVOR_WINDOW_SAMPLES &&
        active_window.samples_since_emit >= EVIVOR_WINDOW_STRIDE) {
        emit_window();
    }
}

/* Core 1 and Core 0 both touch I2C1 (MPU6050 vs MAX30102). The shared_lock
 * critical section serialises each bus transaction between the cores; the
 * sensor drivers themselves stay unmodified. */
static bool mpu6050_init_shared(void) {
    critical_section_enter_blocking(&shared_lock);
    const bool ok = mpu6050_init(EVIVOR_I2C_PORT, EVIVOR_MPU6050_ADDRESS);
    critical_section_exit(&shared_lock);
    return ok;
}

static mpu6050_read_status_t mpu6050_poll_shared(mpu6050_sample_t *sample) {
    critical_section_enter_blocking(&shared_lock);
    const mpu6050_read_status_t status =
        mpu6050_poll_sample(EVIVOR_I2C_PORT, EVIVOR_MPU6050_ADDRESS, sample);
    critical_section_exit(&shared_lock);
    return status;
}

static void sample_tick(uint64_t now_us) {
    if (!sensor_status.online) {
        if (now_us < retry_us) return;
        if (!mpu6050_init_shared()) {
            sensor_status.init_errors++;
            retry_us = time_us_64() + EVIVOR_IMU_RETRY_US;
        } else {
            sensor_status.online = true;
            sensor_status.sample_valid = false;
            last_capture_us = 0;
            evivor_preprocess_reset(&preprocess);
            imu_window_init(&active_window);
            next_poll_us = time_us_64() + EVIVOR_IMU_POLL_US;
        }
        publish_status();
        return;
    }
    if (now_us < next_poll_us) return;
    next_poll_us += EVIVOR_IMU_POLL_US;
    if (next_poll_us <= now_us) next_poll_us = now_us + EVIVOR_IMU_POLL_US;

    mpu6050_sample_t sample;
    switch (mpu6050_poll_shared(&sample)) {
    case MPU6050_SAMPLE_READY:
        handle_sample(now_us, &sample);
        break;
    case MPU6050_NO_DATA:
        break;
    default:
        sensor_status.online = false;
        sensor_status.sample_valid = false;
        sensor_status.read_errors++;
        imu_window_init(&active_window);
        retry_us = time_us_64() + EVIVOR_IMU_RETRY_US;
        break;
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

static bool run_pending_inference(void) {
    static float window_copy[EVIVOR_WINDOW_SAMPLES * EVIVOR_WINDOW_CHANNELS];
    critical_section_enter_blocking(&shared_lock);
    const bool has_pending = pending_sequence != consumed_sequence;
    if (has_pending) memcpy(window_copy, pending_window, sizeof(window_copy));
    consumed_sequence = pending_sequence;
    critical_section_exit(&shared_lock);
    if (!has_pending) return false;

    evivor_inference_result_t result = {0};
    const evivor_inference_status_t status = evivor_inference_run_normalized(
        window_copy, EVIVOR_WINDOW_SAMPLES * EVIVOR_WINDOW_CHANNELS, &result);
    if (status != EVIVOR_INFERENCE_OK) {
        printf("ML inference error: %d\n", (int)status);
        return true;
    }
    printf("ML window #%lu | UNVALIDATED_PREDICTION (sensor axis alignment "
           "not verified; demo fall-candidate alert only) | output_q=%d | P(Fall)=%.4f | decision=%s\n",
           (unsigned long)consumed_sequence, (int)result.output_int8,
           result.fall_probability, result.is_fall ? "FALL_CANDIDATE" : "NORMAL");
    evivor_upload_on_inference(&uploader, result.is_fall);
    return true;
}

static void print_status(const imu_status_t *status) {
    printf("IMU=%s | samples=%lu decimated=%lu windows=%lu gaps=%lu "
           "read_errors=%lu init_errors=%lu",
           status->online ? "ONLINE" : "OFFLINE",
           (unsigned long)status->samples, (unsigned long)status->decimated,
           (unsigned long)status->windows_emitted, (unsigned long)status->gaps,
           (unsigned long)status->read_errors, (unsigned long)status->init_errors);
    if (status->sample_valid) {
        printf(" | sample_age_us=%llu | sensor [ax,ay,az,gx,gy,gz]="
               "[%.4f,%.4f,%.4f,%.3f,%.3f,%.3f]",
               (unsigned long long)(time_us_64() - status->last_sample_us),
               status->latest.ax_g, status->latest.ay_g, status->latest.az_g,
               status->latest.gx_dps, status->latest.gy_dps, status->latest.gz_dps);
    }
    printf("\n");
}

static void print_health_status(const evivor_health_snapshot_t *snapshot,
                                const evivor_upload_t *upload) {
    printf("VITALS | MAX30102=%s | HR=",
           snapshot->sensor_online ? "ONLINE" : "OFFLINE");
    if (snapshot->vitals_fresh && snapshot->vitals.hr_valid) {
        printf("%dbpm", snapshot->vitals.hr_bpm);
    } else {
        printf("--");
    }
    printf(" | SpO2=");
    if (snapshot->vitals_fresh && snapshot->vitals.spo2_valid) {
        printf("%d%%", snapshot->vitals.spo2_percent);
    } else {
        printf("--");
    }
    printf(" | TEMP=");
    if (snapshot->temp_valid) {
        printf("%.2fC", (double)snapshot->temp_c);
    } else {
        printf("--");
    }
    printf(" | TEMP_STATUS=%s | VITALS_REJECT=0x%02lx | BACKEND=%s | heartbeats=%lu | events=%lu | failures=%lu\n",
           evivor_temp_state_name(snapshot->temp_state),
           snapshot->vitals_fresh
               ? (unsigned long)snapshot->vitals.reject_reasons
               : 0ul,
           upload->configured ? "CONFIGURED" : "NOT_CONFIGURED",
           (unsigned long)upload->heartbeats_ok,
           (unsigned long)upload->events_ok,
           (unsigned long)upload->failures);
}

/* Core 0 sensor adapters: both MAX30102 operations share I2C1 with the Core 1
 * MPU6050 poll, so each transaction is bracketed by shared_lock. */
static bool hw_max30102_init(void *ctx) {
    (void)ctx;
    critical_section_enter_blocking(&shared_lock);
    const bool ok = max30102_init(EVIVOR_I2C_PORT, EVIVOR_MAX30102_ADDRESS);
    critical_section_exit(&shared_lock);
    return ok;
}

static int hw_max30102_read(void *ctx, evivor_vitals_sample_t *samples,
                            size_t capacity) {
    (void)ctx;
    max30102_sample_t raw[EVIVOR_HEALTH_FIFO_BATCH];
    if (capacity > EVIVOR_HEALTH_FIFO_BATCH) capacity = EVIVOR_HEALTH_FIFO_BATCH;
    critical_section_enter_blocking(&shared_lock);
    const int count = max30102_read_fifo(EVIVOR_I2C_PORT,
                                         EVIVOR_MAX30102_ADDRESS, raw, capacity);
    critical_section_exit(&shared_lock);
    if (count <= 0) return count;
    size_t available = (size_t)count;
    if (available > capacity) available = capacity;
    for (size_t i = 0; i < available; ++i) {
        samples[i].red = raw[i].red;
        samples[i].ir = raw[i].ir;
    }
    return (int)available;
}

static ds18b20_result_t hw_ds18b20_init(void *ctx) {
    (void)ctx;
    return ds18b20_init(EVIVOR_DS18B20_PIN);
}

static ds18b20_result_t hw_ds18b20_start(void *ctx) {
    (void)ctx;
    return ds18b20_start_conversion(EVIVOR_DS18B20_PIN);
}

static ds18b20_result_t hw_ds18b20_read(void *ctx, float *temperature_c) {
    (void)ctx;
    return ds18b20_read_temperature_c(EVIVOR_DS18B20_PIN, temperature_c);
}

int main(void) {
    stdio_init_all();
    sleep_ms(1800);
    printf("\nEVIVor live pipeline - Pico 2 W / RP2350\n");
    printf("MPU6050 %u Hz -> 4th-order 20 Hz Butterworth (causal, stateful) -> "
           "decimate/%u -> %u Hz -> %ux%u window -> INT8 model\n",
           EVIVOR_IMU_SAMPLE_HZ, EVIVOR_DECIMATION_FACTOR, EVIVOR_MODEL_SAMPLE_HZ,
           EVIVOR_WINDOW_SAMPLES, EVIVOR_WINDOW_CHANNELS);
    printf("Hardware DLPF_CFG=3 (~44 Hz accel / ~42 Hz gyro) is an ADDITIONAL filter, "
           "not part of the training pipeline.\n");

    const evivor_inference_status_t model_status = evivor_inference_init();
    printf("ML model: %s | arena=%lu bytes | reason=%s\n",
           model_status == EVIVOR_INFERENCE_OK ? "READY" : "INIT FAILED",
           (unsigned long)evivor_inference_arena_used_bytes(),
           evivor_inference_last_error());
    printf("Predictions are UNVALIDATED: physical axis/mounting alignment to the "
           "training data is not yet verified. Fall-candidate alerts are for the "
           "controlled demo only, not reliable fall detection.\n");

    critical_section_init(&shared_lock);

    evivor_health_io_t health_io;
    health_io.ctx = NULL;
    health_io.max30102_init = hw_max30102_init;
    health_io.max30102_read = hw_max30102_read;
    health_io.ds18b20_init = hw_ds18b20_init;
    health_io.ds18b20_start = hw_ds18b20_start;
    health_io.ds18b20_read = hw_ds18b20_read;
    evivor_health_init(&health_monitor, &health_io);

    evivor_upload_config_t backend_config;
    evivor_upload_default_config(&backend_config);
    evivor_upload_init(&uploader, &backend_config, get_rand_32());

    multicore_launch_core1(acquire_imu);
    evivor_wifi_init();

    absolute_time_t next_status = delayed_by_ms(get_absolute_time(), 2000);
    while (true) {
        const uint64_t now_ms =
            (uint64_t)to_ms_since_boot(get_absolute_time());
        evivor_wifi_step(now_ms);
        evivor_health_step(&health_monitor, now_ms, &health_snapshot);
        run_pending_inference();
        evivor_upload_step(&uploader, now_ms,
                           evivor_wifi_state() == EVIVOR_WIFI_CONNECTED,
                           &health_snapshot);
        if (absolute_time_diff_us(get_absolute_time(), next_status) <= 0) {
            imu_status_t status;
            critical_section_enter_blocking(&shared_lock);
            status = published_status;
            critical_section_exit(&shared_lock);
            print_status(&status);
            print_health_status(&health_snapshot, &uploader);
            next_status = delayed_by_ms(get_absolute_time(), 2000);
        }
        sleep_ms(20);
    }
}
