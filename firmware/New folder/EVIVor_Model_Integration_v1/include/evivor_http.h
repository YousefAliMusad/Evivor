#ifndef EVIVOR_HTTP_H
#define EVIVOR_HTTP_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

/*
 * Minimal non-blocking HTTP/1.1 POST client over the lwIP raw TCP API.
 *
 * The Pico 2 W lwIP configuration has NO_SYS=1 and no sockets/netconn layer,
 * so this module uses tcp_new()/tcp_connect()/tcp_write() with callbacks and
 * is stepped from the Core 0 main loop. It is intended for the trusted local
 * LAN demo backend only (plain HTTP, IPv4 literal, no TLS).
 *
 * Only one request is in flight at a time. The caller supplies the complete
 * JSON body and the device API key; the request builder never logs either
 * (and never logs the Authorization header).
 */

#define EVIVOR_HTTP_TX_MAX      512u   /* headers + key (43 chars) + JSON body */
#define EVIVOR_HTTP_RX_MAX      256u
#define EVIVOR_HTTP_TIMEOUT_MS  5000u

struct tcp_pcb;

typedef void (*evivor_http_done_fn)(void *user, bool ok, int status_code);

typedef struct evivor_http_client {
    struct tcp_pcb *pcb;
    uint8_t state;
    uint64_t deadline_ms;
    char tx[EVIVOR_HTTP_TX_MAX];
    size_t tx_len;
    char rx[EVIVOR_HTTP_RX_MAX];
    size_t rx_len;
    int status_code;
    bool status_known;
    bool headers_complete;
    bool peer_closed;
    evivor_http_done_fn done;
    void *user;
} evivor_http_client_t;

/* Reset to idle. Does not touch any active lwIP pcb (call after it closed). */
void evivor_http_init(evivor_http_client_t *client);

/* True from post() until the completion callback has been delivered by step(). */
bool evivor_http_busy(const evivor_http_client_t *client);

/*
 * Build the full HTTP request into `out` (NUL-terminated). Returns its length
 * (excluding NUL), or 0 on invalid input/overflow. Exposed for host tests.
 */
size_t evivor_http_build_request(char *out, size_t cap, const char *host,
                                 uint16_t port, const char *path,
                                 const char *body, const char *api_key);

/*
 * Start a POST to http://host:port/path. `done` is invoked exactly once from
 * evivor_http_step() on success (2xx) or failure. Returns false when the
 * request could not be started (invalid host/config, no pcb, lwIP error).
 */
bool evivor_http_post(evivor_http_client_t *client, const char *host,
                      uint16_t port, const char *path, const char *body,
                      const char *api_key, uint64_t now_ms,
                      evivor_http_done_fn done, void *user);

/* Advance timeouts and deliver a pending completion. Non-blocking. */
void evivor_http_step(evivor_http_client_t *client, uint64_t now_ms);

#endif /* EVIVOR_HTTP_H */
