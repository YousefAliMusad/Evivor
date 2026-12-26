#include "evivor_upload.h"

#include <stdio.h>
#include <string.h>

#if defined(__has_include)
#  if __has_include("evivor_secrets.h")
#    include "evivor_secrets.h"
#  endif
#endif

#ifndef EVIVOR_BACKEND_HOST
#define EVIVOR_BACKEND_HOST ""
#endif
#ifndef EVIVOR_BACKEND_PORT
#define EVIVOR_BACKEND_PORT 5000
#endif
#ifndef EVIVOR_DEVICE_API_KEY
#define EVIVOR_DEVICE_API_KEY ""
#endif
#ifndef EVIVOR_FIRMWARE_VERSION
#define EVIVOR_FIRMWARE_VERSION "evivor-demo-1.0"
#endif

#define EVIVOR_UPLOAD_HEARTBEAT_PATH "/api/v1/device/heartbeat"
#define EVIVOR_UPLOAD_EVENT_PATH     "/api/v1/device/events"

void evivor_upload_default_config(evivor_upload_config_t *cfg) {
    if (cfg == NULL) return;
    cfg->host = EVIVOR_BACKEND_HOST;
    cfg->port = (uint16_t)EVIVOR_BACKEND_PORT;
    cfg->api_key = EVIVOR_DEVICE_API_KEY;
    cfg->firmware_version = EVIVOR_FIRMWARE_VERSION;
}

static bool json_token_safe(const char *text) {
    if (text == NULL || text[0] == '\0') return false;
    for (const char *p = text; *p != '\0'; ++p) {
        const char ch = *p;
        const bool allowed = (ch >= 'a' && ch <= 'z') ||
                             (ch >= 'A' && ch <= 'Z') ||
                             (ch >= '0' && ch <= '9') ||
                             ch == '.' || ch == '_' || ch == '-';
        if (!allowed) return false;
    }
    return true;
}

static bool append_text(char *buffer, size_t cap, size_t *length,
                        const char *text) {
    const size_t add = strlen(text);
    if (*length + add >= cap) return false;
    memcpy(buffer + *length, text, add + 1u);
    *length += add;
    return true;
}

static bool append_long(char *buffer, size_t cap, size_t *length,
                        const char *format, long value) {
    char part[32];
    const int written = snprintf(part, sizeof(part), format, value);
    if (written <= 0 || (size_t)written >= sizeof(part)) return false;
    return append_text(buffer, cap, length, part);
}

static bool append_field_prefix(char *buffer, size_t cap, size_t *length,
                                bool *first, const char *field) {
    if (!*first) {
        if (!append_text(buffer, cap, length, ",")) return false;
    }
    *first = false;
    if (!append_text(buffer, cap, length, "\"")) return false;
    if (!append_text(buffer, cap, length, field)) return false;
    return append_text(buffer, cap, length, "\":");
}

static bool append_integer_field(char *buffer, size_t cap, size_t *length,
                                 bool *first, const char *field,
                                 const char *format, long value) {
    if (!append_field_prefix(buffer, cap, length, first, field)) return false;
    return append_long(buffer, cap, length, format, value);
}

static bool append_raw_field(char *buffer, size_t cap, size_t *length,
                             bool *first, const char *field, const char *raw) {
    if (!append_field_prefix(buffer, cap, length, first, field)) return false;
    return append_text(buffer, cap, length, raw);
}

static bool build_heartbeat_body(const evivor_upload_t *upload,
                                 const evivor_health_snapshot_t *snapshot,
                                 char *body, size_t cap) {
    const char *version = upload->cfg.firmware_version;
    if (!json_token_safe(version)) version = "evivor-demo-1.0";
    if (version == NULL || version[0] == '\0') return false;

    size_t length = 0u;
    body[0] = '\0';
    if (!append_text(body, cap, &length, "{\"firmware_version\":\"")) return false;
    if (!append_text(body, cap, &length, version)) return false;
    if (!append_text(body, cap, &length, "\",\"readings\":[")) return false;

    bool first = true;
    bool reading_open = false;
    const evivor_vitals_result_t *v = &snapshot->vitals;
    if (snapshot->vitals_fresh && v->hr_valid &&
        v->hr_bpm >= 20 && v->hr_bpm <= 250) {
        if (!append_text(body, cap, &length, "{")) return false;
        reading_open = true;
        if (!append_integer_field(body, cap, &length, &first, "heart_rate_bpm",
                                  "%ld", (long)v->hr_bpm)) return false;
    }
    if (snapshot->vitals_fresh && v->spo2_valid &&
        v->spo2_percent >= 50 && v->spo2_percent <= 100) {
        if (!reading_open) {
            if (!append_text(body, cap, &length, "{")) return false;
            reading_open = true;
        }
        if (!append_integer_field(body, cap, &length, &first, "spo2_percent",
                                  "%ld", (long)v->spo2_percent)) return false;
    }
    if (snapshot->temp_valid) {
        char number[24];
        const int written = snprintf(number, sizeof(number), "%.2f",
                                     (double)snapshot->temp_c);
        if (written <= 0 || (size_t)written >= sizeof(number)) return false;
        if (!reading_open) {
            if (!append_text(body, cap, &length, "{")) return false;
            reading_open = true;
        }
        if (!append_raw_field(body, cap, &length, &first, "body_temperature_c",
                              number)) return false;
    }
    /* No genuine fresh reading yet: send the heartbeat with readings:[] so the
     * device stays visible online; never fabricate placeholder values. */
    if (reading_open && !append_text(body, cap, &length, "}")) return false;
    if (!append_text(body, cap, &length, "]}")) return false;
    return true;
}

static void upload_start_event(evivor_upload_t *upload) {
    upload->event_counter++;
    (void)snprintf(upload->event_id, sizeof(upload->event_id),
                   "fall-%08lx-%08lx",
                   (unsigned long)upload->boot_nonce,
                   (unsigned long)upload->event_counter);
    upload->event_pending = true;
    upload->next_request_ms = 0u;
    printf("FALL_EVENT_QUEUED | event_id=%s\n", upload->event_id);
}

void evivor_upload_init(evivor_upload_t *upload,
                        const evivor_upload_config_t *cfg, uint32_t boot_nonce) {
    if (upload == NULL) return;
    memset(upload, 0, sizeof(*upload));
    if (cfg != NULL) upload->cfg = *cfg;
    evivor_http_init(&upload->http);
    upload->in_flight = EVIVOR_UPLOAD_NONE;
    upload->boot_nonce = boot_nonce != 0u ? boot_nonce : 1u;
    upload->configured = upload->cfg.host != NULL && upload->cfg.host[0] != '\0' &&
                         upload->cfg.port != 0u && upload->cfg.api_key != NULL &&
                         upload->cfg.api_key[0] != '\0';
    if (upload->configured) {
        printf("BACKEND=CONFIGURED | host=%s | port=%u\n", upload->cfg.host,
               (unsigned)upload->cfg.port);
    } else {
        printf("BACKEND=NOT_CONFIGURED\n");
    }
}

void evivor_upload_on_inference(evivor_upload_t *upload, bool fall_candidate) {
    if (upload == NULL || !upload->configured) return;
    if (!fall_candidate) {
        upload->fall_run_active = false;
        return;
    }
    if (upload->fall_run_active) return; /* same continuous candidate run */

    upload->fall_run_active = true;
    if (!upload->event_pending) {
        upload_start_event(upload);
    } else if (upload->event_followups < EVIVOR_UPLOAD_MAX_FOLLOWUPS) {
        /* A distinct new fall run began while the previous event is still
         * pending delivery. Queue one follow-up event after it succeeds. */
        upload->event_followups++;
    }
}

static uint32_t upload_next_retry_ms(uint32_t current_ms) {
    if (current_ms == 0u) return EVIVOR_UPLOAD_RETRY_MIN_MS;
    if (current_ms >= EVIVOR_UPLOAD_RETRY_MAX_MS) {
        return EVIVOR_UPLOAD_RETRY_MAX_MS;
    }
    const uint32_t doubled = current_ms * 2u;
    return doubled > EVIVOR_UPLOAD_RETRY_MAX_MS ? EVIVOR_UPLOAD_RETRY_MAX_MS
                                                : doubled;
}

static void upload_request_failed(evivor_upload_t *upload,
                                  evivor_upload_kind_t kind, int status_code) {
    upload->failures++;
    upload->last_error_status = status_code;
    if (kind == EVIVOR_UPLOAD_EVENT) {
        upload->event_retry_ms = upload_next_retry_ms(upload->event_retry_ms);
        upload->next_request_ms = upload->now_ms + upload->event_retry_ms;
        printf("UPLOAD_FAILED | kind=FALL_EVENT | event_id=%s | status=%d | retry_ms=%lu\n",
               upload->event_id, status_code,
               (unsigned long)upload->event_retry_ms);
    } else {
        upload->heartbeat_retry_ms =
            upload_next_retry_ms(upload->heartbeat_retry_ms);
        upload->next_heartbeat_ms = upload->now_ms + upload->heartbeat_retry_ms;
        printf("UPLOAD_FAILED | kind=HEARTBEAT | status=%d | retry_ms=%lu\n",
               status_code, (unsigned long)upload->heartbeat_retry_ms);
    }
}

static void upload_http_done(void *user, bool ok, int status_code) {
    evivor_upload_t *upload = (evivor_upload_t *)user;
    if (upload == NULL) return;
    const evivor_upload_kind_t kind = upload->in_flight;
    upload->in_flight = EVIVOR_UPLOAD_NONE;
    if (kind == EVIVOR_UPLOAD_NONE) return;

    if (!ok) {
        upload_request_failed(upload, kind, status_code);
        return;
    }

    if (kind == EVIVOR_UPLOAD_EVENT) {
        upload->events_ok++;
        upload->event_pending = false;
        upload->event_retry_ms = 0u;
        upload->next_request_ms = 0u;
        printf("FALL_EVENT_DELIVERED | event_id=%s | count=%lu\n",
               upload->event_id, (unsigned long)upload->events_ok);
        if (upload->event_followups > 0u) {
            upload->event_followups--;
            upload_start_event(upload);
        }
    } else {
        upload->heartbeats_ok++;
        upload->heartbeat_retry_ms = 0u;
        upload->next_heartbeat_ms = upload->now_ms + EVIVOR_UPLOAD_HEARTBEAT_MS;
        printf("HEARTBEAT_OK | count=%lu\n",
               (unsigned long)upload->heartbeats_ok);
    }
}

void evivor_upload_step(evivor_upload_t *upload, uint64_t now_ms, bool link_up,
                        const evivor_health_snapshot_t *snapshot) {
    if (upload == NULL) return;
    upload->now_ms = now_ms;
    evivor_http_step(&upload->http, now_ms);
    if (!upload->configured || snapshot == NULL || !link_up) return;
    if (upload->in_flight != EVIVOR_UPLOAD_NONE) return;

    if (upload->event_pending && now_ms >= upload->next_request_ms) {
        char body[128];
        const int written = snprintf(body, sizeof(body),
                                     "{\"type\":\"FALL\",\"event_id\":\"%s\"}",
                                     upload->event_id);
        if (written <= 0 || (size_t)written >= sizeof(body)) {
            upload_request_failed(upload, EVIVOR_UPLOAD_EVENT, 0);
            return;
        }
        upload->in_flight = EVIVOR_UPLOAD_EVENT;
        const bool started = evivor_http_post(
            &upload->http, upload->cfg.host, upload->cfg.port,
            EVIVOR_UPLOAD_EVENT_PATH, body, upload->cfg.api_key, now_ms,
            upload_http_done, upload);
        if (!started) {
            upload->in_flight = EVIVOR_UPLOAD_NONE;
            upload_request_failed(upload, EVIVOR_UPLOAD_EVENT, 0);
        }
        return;
    }

    if (now_ms >= upload->next_heartbeat_ms) {
        char body[224];
        if (!build_heartbeat_body(upload, snapshot, body, sizeof(body))) {
            /* Body could not be built (e.g. unsafe/oversized version). */
            upload->next_heartbeat_ms = now_ms + 1000u;
            return;
        }
        upload->in_flight = EVIVOR_UPLOAD_HEARTBEAT;
        const bool started = evivor_http_post(
            &upload->http, upload->cfg.host, upload->cfg.port,
            EVIVOR_UPLOAD_HEARTBEAT_PATH, body, upload->cfg.api_key, now_ms,
            upload_http_done, upload);
        if (!started) {
            upload->in_flight = EVIVOR_UPLOAD_NONE;
            upload_request_failed(upload, EVIVOR_UPLOAD_HEARTBEAT, 0);
        }
    }
}
