#ifndef EVIVOR_HEALTH_H
#define EVIVOR_HEALTH_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include "ds18b20.h"
#include "evivor_vitals.h"

/*
 * Core 0 vitals scheduler for the demo hardware:
 *   - MAX30102 FIFO polling -> evivor_vitals estimator (qualified HR/SpO2)
 *   - DS18B20 timed conversion/read -> raw temperature in degrees Celsius
 *
 * Sensor access is injected through callbacks so the scheduling/quality
 * gating logic can be host-tested independently of the I2C/one-wire drivers.
 * Every snapshot only exposes values that were genuinely measured and are
 * still fresh; invalid/unreliable values stay invalid instead of being
 * replaced with placeholders.
 */

#define EVIVOR_HEALTH_FIFO_BATCH        8u
#define EVIVOR_HEALTH_RETRY_MS          2000u
#define EVIVOR_HEALTH_FIFO_ERROR_LIMIT  3u
#define EVIVOR_HEALTH_TEMP_WAIT_MS      800u   /* DS18B20 12-bit needs 750 ms */
#define EVIVOR_HEALTH_TEMP_CYCLE_MS     5000u
#define EVIVOR_HEALTH_VITALS_STALE_MS   3000u
#define EVIVOR_HEALTH_TEMP_STALE_MS     15000u
#define EVIVOR_HEALTH_TEMP_MIN_C        -55.0f
#define EVIVOR_HEALTH_TEMP_MAX_C        125.0f

typedef enum {
    EVIVOR_TEMP_WAITING = 0,
    EVIVOR_TEMP_CONVERTING,
    EVIVOR_TEMP_READY,
    EVIVOR_TEMP_INIT_ERROR,
    EVIVOR_TEMP_NO_DEVICE,
    EVIVOR_TEMP_CRC_ERROR,
    EVIVOR_TEMP_INVALID_ARGUMENT,
    EVIVOR_TEMP_OUT_OF_PHYSICAL_RANGE
} evivor_temp_state_t;

typedef struct {
    void *ctx;
    bool (*max30102_init)(void *ctx);
    int (*max30102_read)(void *ctx, evivor_vitals_sample_t *samples,
                         size_t capacity);
    ds18b20_result_t (*ds18b20_init)(void *ctx);
    ds18b20_result_t (*ds18b20_start)(void *ctx);
    ds18b20_result_t (*ds18b20_read)(void *ctx, float *temperature_c);
} evivor_health_io_t;

typedef struct {
    bool sensor_online;
    bool vitals_fresh;              /* an analysis ran recently */
    evivor_vitals_result_t vitals;  /* valid flags are false when rejected */
    bool temp_valid;
    float temp_c;
    evivor_temp_state_t temp_state;
} evivor_health_snapshot_t;

typedef struct {
    evivor_health_io_t io;
    bool sensor_online;
    bool temp_initialized;
    uint64_t next_sensor_init_ms;
    uint32_t fifo_errors;
    uint32_t sensor_init_attempts;
    evivor_vitals_t vitals;
    bool have_analysis;
    uint64_t last_analysis_ms;

    bool temp_converting;
    uint64_t temp_read_due_ms;
    uint64_t temp_next_start_ms;
    bool temp_have_reading;
    float temp_c;
    uint64_t temp_reading_ms;
    uint32_t temp_readings;
    uint32_t temp_errors;
    uint32_t temp_rejects;
    evivor_temp_state_t temp_state;
} evivor_health_t;

/* `io` must stay valid for the lifetime of `h`. Calls ds18b20_init once. */
void evivor_health_init(evivor_health_t *health, const evivor_health_io_t *io);

/* Advance both sensor schedulers. `snapshot` may be NULL. */
void evivor_health_step(evivor_health_t *health, uint64_t now_ms,
                        evivor_health_snapshot_t *snapshot);
const char *evivor_temp_state_name(evivor_temp_state_t state);

#endif /* EVIVOR_HEALTH_H */
