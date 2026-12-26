#ifndef EVIVOR_UPLOAD_H
#define EVIVOR_UPLOAD_H

#include <stdbool.h>
#include <stdint.h>

#include "evivor_health.h"
#include "evivor_http.h"

/*
 * Backend uploader for the local-LAN judge demo.
 *
 *   - POST /api/v1/device/heartbeat every 5 s with firmware_version and only
 *     fresh, quality-gated readings (heart_rate_bpm, spo2_percent,
 *     body_temperature_c). With no valid reading it sends readings: [] to
 *     keep the device online (never synthetic placeholder values).
 *   - POST /api/v1/device/events with type=FALL for each distinct continuous
 *     fall-candidate run. One run keeps one stable event_id across retries and
 *     never generates more than one alert; a new NORMAL window ends the run.
 *
 * All requests are authenticated with "Authorization: Device <api key>" by
 * evivor_http. Nothing here logs the API key or request headers.
 */

#define EVIVOR_UPLOAD_HEARTBEAT_MS  5000u
#define EVIVOR_UPLOAD_RETRY_MIN_MS  2000u
#define EVIVOR_UPLOAD_RETRY_MAX_MS  30000u
#define EVIVOR_UPLOAD_MAX_FOLLOWUPS 8u

typedef struct {
    const char *host;              /* dotted IPv4 literal on the local LAN */
    uint16_t port;
    const char *api_key;           /* device API key (never logged) */
    const char *firmware_version;
} evivor_upload_config_t;

typedef enum {
    EVIVOR_UPLOAD_NONE = 0,
    EVIVOR_UPLOAD_HEARTBEAT,
    EVIVOR_UPLOAD_EVENT,
} evivor_upload_kind_t;

typedef struct {
    evivor_upload_config_t cfg;
    evivor_http_client_t http;
    bool configured;
    bool event_pending;
    bool fall_run_active;
    uint8_t event_followups;
    uint32_t event_counter;
    uint32_t boot_nonce;
    char event_id[40];

    uint64_t now_ms;
    uint64_t next_heartbeat_ms;
    uint64_t next_request_ms;
    uint32_t heartbeat_retry_ms;
    uint32_t event_retry_ms;
    evivor_upload_kind_t in_flight;

    uint32_t heartbeats_ok;
    uint32_t events_ok;
    uint32_t failures;
    int last_error_status;
} evivor_upload_t;

/* Fill config from include/evivor_secrets.h (empty host/key -> offline). */
void evivor_upload_default_config(evivor_upload_config_t *cfg);

/* boot_nonce should be random per boot (get_rand_32 on hardware). */
void evivor_upload_init(evivor_upload_t *upload,
                        const evivor_upload_config_t *cfg, uint32_t boot_nonce);

/* Feed every completed on-device inference decision (true = FALL_CANDIDATE). */
void evivor_upload_on_inference(evivor_upload_t *upload, bool fall_candidate);

/* Advance HTTP and schedule pending event/heartbeat requests. Non-blocking. */
void evivor_upload_step(evivor_upload_t *upload, uint64_t now_ms, bool link_up,
                        const evivor_health_snapshot_t *snapshot);

#endif /* EVIVOR_UPLOAD_H */
