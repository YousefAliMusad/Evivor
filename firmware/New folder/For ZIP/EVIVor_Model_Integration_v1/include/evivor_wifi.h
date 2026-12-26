#ifndef EVIVOR_WIFI_H
#define EVIVOR_WIFI_H

#include <stdbool.h>
#include <stdint.h>

/*
 * Non-blocking Wi-Fi state machine for the Pico 2 W (CYW43) radio.
 *
 * All functions in this module are called from Core 0 only. Nothing here may
 * be called from the Core 1 acquisition path, and no function blocks waiting
 * for a connection: the asynchronous connect call is used instead of the
 * blocking connect helpers, and the link is monitored by polling the driver
 * status from the Core 0 main loop.
 *
 * The module is optional. When the compiled-in credentials are empty the
 * state machine stays in EVIVOR_WIFI_NOT_CONFIGURED and the sensor/inference
 * pipeline is unaffected.
 */

typedef enum {
    EVIVOR_WIFI_NOT_CONFIGURED = 0, /* no credentials compiled in */
    EVIVOR_WIFI_INIT_FAILED,        /* cyw43_arch_init() returned an error */
    EVIVOR_WIFI_IDLE,               /* initialized, first attempt not started yet */
    EVIVOR_WIFI_CONNECTING,         /* asynchronous join in progress */
    EVIVOR_WIFI_CONNECTED,          /* joined with an IP address */
    EVIVOR_WIFI_RETRYING,           /* waiting out the backoff before the next attempt */
} evivor_wifi_state_t;

/* Initialize the radio and prepare the first connection attempt. Safe to call
 * again to reset the state machine. Never blocks on the network. */
void evivor_wifi_init(void);

/* Advance the state machine by one non-blocking step. `now_ms` is a monotonic
 * millisecond timestamp supplied by the caller (Core 0). */
void evivor_wifi_step(uint64_t now_ms);

evivor_wifi_state_t evivor_wifi_state(void);
const char *evivor_wifi_state_name(void);

/* Assigned IPv4 address as text, or "" when there is none. */
const char *evivor_wifi_ip_address(void);

/* Override the compiled-in credentials (NULL keeps the current value). An
 * empty string means "not configured". Intended for runtime provisioning and
 * for host tests; the firmware otherwise uses include/evivor_secrets.h. */
void evivor_wifi_set_credentials(const char *ssid, const char *password);

/* Bounded exponential backoff for retry number `attempt` (1-based) in ms. */
uint32_t evivor_wifi_backoff_ms(uint32_t attempt);

#endif /* EVIVOR_WIFI_H */
