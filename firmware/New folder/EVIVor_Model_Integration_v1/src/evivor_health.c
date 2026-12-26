#include "evivor_health.h"

#include <stdio.h>
#include <string.h>

static evivor_temp_state_t temp_state_from_result(ds18b20_result_t result) {
    switch (result) {
        case DS18B20_OK: return EVIVOR_TEMP_WAITING;
        case DS18B20_INIT_ERROR: return EVIVOR_TEMP_INIT_ERROR;
        case DS18B20_NO_DEVICE: return EVIVOR_TEMP_NO_DEVICE;
        case DS18B20_CRC_ERROR: return EVIVOR_TEMP_CRC_ERROR;
        case DS18B20_INVALID_ARGUMENT: return EVIVOR_TEMP_INVALID_ARGUMENT;
        default: return EVIVOR_TEMP_INVALID_ARGUMENT;
    }
}

const char *evivor_temp_state_name(evivor_temp_state_t state) {
    switch (state) {
        case EVIVOR_TEMP_WAITING: return "WAITING";
        case EVIVOR_TEMP_CONVERTING: return "CONVERTING";
        case EVIVOR_TEMP_READY: return "READY";
        case EVIVOR_TEMP_INIT_ERROR: return "INIT_ERROR";
        case EVIVOR_TEMP_NO_DEVICE: return "NO_DEVICE";
        case EVIVOR_TEMP_CRC_ERROR: return "CRC_ERROR";
        case EVIVOR_TEMP_INVALID_ARGUMENT: return "INVALID_ARGUMENT";
        case EVIVOR_TEMP_OUT_OF_PHYSICAL_RANGE: return "OUT_OF_PHYSICAL_RANGE";
        default: return "UNKNOWN";
    }
}

void evivor_health_init(evivor_health_t *health, const evivor_health_io_t *io) {
    if (health == NULL) return;
    memset(health, 0, sizeof(*health));
    health->temp_state = EVIVOR_TEMP_WAITING;
    if (io != NULL) health->io = *io;
    evivor_vitals_init(&health->vitals);
    const ds18b20_result_t init_result =
        health->io.ds18b20_init != NULL
            ? health->io.ds18b20_init(health->io.ctx)
            : DS18B20_INVALID_ARGUMENT;
    if (init_result == DS18B20_OK) {
        health->temp_initialized = true;
    } else {
        health->temp_state = temp_state_from_result(init_result);
        printf("DS18B20=%s | phase=init\n", ds18b20_result_name(init_result));
    }
}

static void health_sensor_online(evivor_health_t *health) {
    health->sensor_online = true;
    health->fifo_errors = 0u;
    evivor_vitals_init(&health->vitals);
    health->have_analysis = false;
    health->last_analysis_ms = 0u;
    printf("MAX30102=ONLINE\n");
}

static void health_sensor_offline(evivor_health_t *health, uint64_t now_ms) {
    health->sensor_online = false;
    health->fifo_errors = 0u;
    health->have_analysis = false;
    health->next_sensor_init_ms = now_ms + EVIVOR_HEALTH_RETRY_MS;
}

static void health_step_max30102(evivor_health_t *health, uint64_t now_ms) {
    if (!health->sensor_online) {
        if (now_ms < health->next_sensor_init_ms) return;
        health->sensor_init_attempts++;
        const bool ok = health->io.max30102_init != NULL &&
                        health->io.max30102_init(health->io.ctx);
        if (ok) {
            health_sensor_online(health);
        } else {
            health->next_sensor_init_ms = now_ms + EVIVOR_HEALTH_RETRY_MS;
            if (health->sensor_init_attempts == 1u ||
                (health->sensor_init_attempts % 15u) == 0u) {
                printf("MAX30102=OFFLINE | retry_ms=%u\n",
                       (unsigned)EVIVOR_HEALTH_RETRY_MS);
            }
        }
        return;
    }

    evivor_vitals_sample_t samples[EVIVOR_HEALTH_FIFO_BATCH];
    const int count = health->io.max30102_read != NULL
                          ? health->io.max30102_read(health->io.ctx, samples,
                                                     EVIVOR_HEALTH_FIFO_BATCH)
                          : -1;
    if (count < 0) {
        health->fifo_errors++;
        if (health->fifo_errors >= EVIVOR_HEALTH_FIFO_ERROR_LIMIT) {
            health_sensor_offline(health, now_ms);
            printf("MAX30102=OFFLINE | reason=read_error | retry_ms=%u\n",
                   (unsigned)EVIVOR_HEALTH_RETRY_MS);
        }
        return;
    }
    health->fifo_errors = 0u;

    size_t available = (size_t)count;
    if (available > EVIVOR_HEALTH_FIFO_BATCH) available = EVIVOR_HEALTH_FIFO_BATCH;
    for (size_t i = 0; i < available; ++i) {
        bool evaluated = false;
        (void)evivor_vitals_push(&health->vitals, samples[i].red, samples[i].ir,
                                 &evaluated);
        if (evaluated) {
            health->last_analysis_ms = now_ms;
            health->have_analysis = true;
        }
    }
}

static void health_temp_failure(evivor_health_t *health, uint64_t now_ms,
                                ds18b20_result_t result, const char *phase) {
    health->temp_errors++;
    health->temp_state = temp_state_from_result(result);
    if (health->temp_errors == 1u || (health->temp_errors % 15u) == 0u) {
        printf("DS18B20=%s | phase=%s | attempts=%lu\n",
               ds18b20_result_name(result), phase,
               (unsigned long)health->temp_errors);
    }
    health->temp_next_start_ms = now_ms + EVIVOR_HEALTH_RETRY_MS;
}

static void health_step_ds18b20(evivor_health_t *health, uint64_t now_ms) {
    if (!health->temp_initialized) return;
    if (health->temp_converting) {
        if (now_ms < health->temp_read_due_ms) return;
        health->temp_converting = false;
        float reading = 0.0f;
        const ds18b20_result_t result =
            health->io.ds18b20_read != NULL
                ? health->io.ds18b20_read(health->io.ctx, &reading)
                : DS18B20_INVALID_ARGUMENT;
        if (result != DS18B20_OK) {
            health_temp_failure(health, now_ms, result, "read");
            return;
        }
        health->temp_errors = 0u;
        if (reading >= EVIVOR_HEALTH_TEMP_MIN_C &&
            reading <= EVIVOR_HEALTH_TEMP_MAX_C) {
            health->temp_c = reading;
            health->temp_have_reading = true;
            health->temp_reading_ms = now_ms;
            health->temp_readings++;
            health->temp_state = EVIVOR_TEMP_READY;
            printf("TEMP_READING | c=%.2f\n", (double)reading);
        } else {
            health->temp_rejects++;
            health->temp_state = EVIVOR_TEMP_OUT_OF_PHYSICAL_RANGE;
            if (health->temp_rejects == 1u || (health->temp_rejects % 12u) == 0u) {
                printf("TEMP_REJECTED | c=%.2f | reason=physical_range\n",
                       (double)reading);
            }
        }
        health->temp_next_start_ms = now_ms + EVIVOR_HEALTH_TEMP_CYCLE_MS;
        return;
    }

    if (now_ms < health->temp_next_start_ms) return;
    const ds18b20_result_t result =
        health->io.ds18b20_start != NULL
            ? health->io.ds18b20_start(health->io.ctx)
            : DS18B20_INVALID_ARGUMENT;
    if (result != DS18B20_OK) {
        health_temp_failure(health, now_ms, result, "conversion_start");
        return;
    }
    health->temp_converting = true;
    health->temp_state = EVIVOR_TEMP_CONVERTING;
    health->temp_read_due_ms = now_ms + EVIVOR_HEALTH_TEMP_WAIT_MS;
}

void evivor_health_step(evivor_health_t *health, uint64_t now_ms,
                        evivor_health_snapshot_t *snapshot) {
    if (snapshot != NULL) memset(snapshot, 0, sizeof(*snapshot));
    if (health == NULL) return;

    health_step_max30102(health, now_ms);
    health_step_ds18b20(health, now_ms);

    if (snapshot == NULL) return;
    snapshot->sensor_online = health->sensor_online;
    snapshot->temp_state = health->temp_state;
    if (health->sensor_online && health->have_analysis &&
        now_ms >= health->last_analysis_ms &&
        now_ms - health->last_analysis_ms <= EVIVOR_HEALTH_VITALS_STALE_MS) {
        snapshot->vitals_fresh = true;
        snapshot->vitals = health->vitals.result;
    }
    if (health->temp_have_reading && now_ms >= health->temp_reading_ms &&
        now_ms - health->temp_reading_ms <= EVIVOR_HEALTH_TEMP_STALE_MS) {
        snapshot->temp_valid = true;
        snapshot->temp_c = health->temp_c;
    }
}
