#include "evivor_wifi.h"

#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#include "pico/cyw43_arch.h"
#include "lwip/ip4_addr.h"
#include "lwip/netif.h"

#if defined(__has_include)
#  if __has_include("evivor_secrets.h")
#    include "evivor_secrets.h"
#  endif
#endif

#ifndef EVIVOR_WIFI_SSID
#define EVIVOR_WIFI_SSID ""
#endif
#ifndef EVIVOR_WIFI_PASSWORD
#define EVIVOR_WIFI_PASSWORD ""
#endif

/* Retry backoff: 2 s, 4 s, 8 s, ... capped at 60 s. Bounded so a failed or
 * flaky access point never causes an unbounded retry storm. */
#define EVIVOR_WIFI_BACKOFF_BASE_MS 2000u
#define EVIVOR_WIFI_BACKOFF_MAX_MS  60000u

/* WPA2 (AES or mixed) PSK is the compatibility sweet spot for home routers. */
#define EVIVOR_WIFI_AUTH CYW43_AUTH_WPA2_MIXED_PSK

/* Rate limit for the periodic "still connected" status line. */
#define EVIVOR_WIFI_REPORT_MS 30000u

static const char *wifi_ssid = EVIVOR_WIFI_SSID;
static const char *wifi_password = EVIVOR_WIFI_PASSWORD;

static evivor_wifi_state_t wifi_state = EVIVOR_WIFI_NOT_CONFIGURED;
static uint32_t attempt;
static uint64_t next_attempt_ms;
static uint64_t next_report_ms;
static char ip_text[16];
static bool have_ip;

uint32_t evivor_wifi_backoff_ms(uint32_t tries) {
    uint32_t delay = EVIVOR_WIFI_BACKOFF_BASE_MS;
    for (uint32_t i = 1u; i < tries && delay < EVIVOR_WIFI_BACKOFF_MAX_MS; ++i) {
        delay *= 2u;
        if (delay > EVIVOR_WIFI_BACKOFF_MAX_MS) delay = EVIVOR_WIFI_BACKOFF_MAX_MS;
    }
    return delay;
}

void evivor_wifi_set_credentials(const char *ssid, const char *password) {
    if (ssid != NULL) wifi_ssid = ssid;
    if (password != NULL) wifi_password = password;
}

static bool credentials_present(void) {
    return wifi_ssid != NULL && wifi_password != NULL &&
           wifi_ssid[0] != '\0' && wifi_password[0] != '\0';
}

static void refresh_ip(void) {
    have_ip = false;
    ip_text[0] = '\0';
    const ip4_addr_t *address = netif_ip4_addr(&cyw43_state.netif[CYW43_ITF_STA]);
    if (address == NULL) return;
    const char *text = ip4addr_ntoa(address);
    if (text == NULL || strcmp(text, "0.0.0.0") == 0) return;
    size_t length = strlen(text);
    if (length > sizeof(ip_text) - 1u) length = sizeof(ip_text) - 1u;
    memcpy(ip_text, text, length);
    ip_text[length] = '\0';
    have_ip = true;
}

static void begin_attempt(uint64_t now_ms) {
    attempt++;
    if (attempt == 1u) {
        printf("WIFI_CONNECTING\n");
    } else {
        printf("WIFI_RETRYING | attempt=%u\n", (unsigned)attempt);
    }
    if (cyw43_arch_wifi_connect_async(wifi_ssid, wifi_password, EVIVOR_WIFI_AUTH) == 0) {
        wifi_state = EVIVOR_WIFI_CONNECTING;
    } else {
        wifi_state = EVIVOR_WIFI_RETRYING;
        next_attempt_ms = now_ms + evivor_wifi_backoff_ms(attempt);
    }
}

void evivor_wifi_init(void) {
    attempt = 0u;
    next_attempt_ms = 0u;
    next_report_ms = 0u;
    have_ip = false;
    ip_text[0] = '\0';

    if (!credentials_present()) {
        wifi_state = EVIVOR_WIFI_NOT_CONFIGURED;
        printf("WIFI_NOT_CONFIGURED\n");
        return;
    }

    const int rc = cyw43_arch_init();
    if (rc != 0) {
        wifi_state = EVIVOR_WIFI_INIT_FAILED;
        printf("WIFI_INIT_FAILED | code=%d\n", rc);
        return;
    }
    cyw43_arch_enable_sta_mode();
    wifi_state = EVIVOR_WIFI_IDLE;
    printf("WIFI_INIT_OK\n");
}

void evivor_wifi_step(uint64_t now_ms) {
    switch (wifi_state) {
    case EVIVOR_WIFI_NOT_CONFIGURED:
    case EVIVOR_WIFI_INIT_FAILED:
        return;

    case EVIVOR_WIFI_CONNECTED:
        if (cyw43_tcpip_link_status(&cyw43_state, CYW43_ITF_STA) == CYW43_LINK_UP) {
            refresh_ip();
            if (now_ms >= next_report_ms) {
                printf("WIFI_CONNECTED | ip=%s\n", have_ip ? ip_text : "unknown");
                next_report_ms = now_ms + EVIVOR_WIFI_REPORT_MS;
            }
        } else {
            /* Was connected, link dropped: report once and start backing off. */
            printf("WIFI_DISCONNECTED\n");
            have_ip = false;
            ip_text[0] = '\0';
            attempt = 0u;
            next_attempt_ms = now_ms + evivor_wifi_backoff_ms(0u);
            wifi_state = EVIVOR_WIFI_RETRYING;
        }
        return;

    case EVIVOR_WIFI_CONNECTING: {
        const int link = cyw43_tcpip_link_status(&cyw43_state, CYW43_ITF_STA);
        if (link == CYW43_LINK_UP) {
            refresh_ip();
            attempt = 0u;
            wifi_state = EVIVOR_WIFI_CONNECTED;
            printf("WIFI_CONNECTED | ip=%s\n", have_ip ? ip_text : "unknown");
            next_report_ms = now_ms + EVIVOR_WIFI_REPORT_MS;
        } else if (link != CYW43_LINK_JOIN && link != CYW43_LINK_NOIP) {
            /* Attempt ended without a usable link: wait out the backoff. */
            wifi_state = EVIVOR_WIFI_RETRYING;
            next_attempt_ms = now_ms + evivor_wifi_backoff_ms(attempt);
        }
        return;
    }

    case EVIVOR_WIFI_IDLE:
    case EVIVOR_WIFI_RETRYING:
        if (now_ms >= next_attempt_ms) begin_attempt(now_ms);
        return;

    default:
        return;
    }
}

evivor_wifi_state_t evivor_wifi_state(void) {
    return wifi_state;
}

const char *evivor_wifi_state_name(void) {
    switch (wifi_state) {
    case EVIVOR_WIFI_NOT_CONFIGURED: return "NOT_CONFIGURED";
    case EVIVOR_WIFI_INIT_FAILED: return "INIT_FAILED";
    case EVIVOR_WIFI_IDLE: return "IDLE";
    case EVIVOR_WIFI_CONNECTING: return "CONNECTING";
    case EVIVOR_WIFI_CONNECTED: return "CONNECTED";
    case EVIVOR_WIFI_RETRYING: return "RETRYING";
    default: return "UNKNOWN";
    }
}

const char *evivor_wifi_ip_address(void) {
    return have_ip ? ip_text : "";
}
