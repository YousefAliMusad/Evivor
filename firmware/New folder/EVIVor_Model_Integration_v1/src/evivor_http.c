#include "evivor_http.h"

#include <stdio.h>
#include <string.h>

#include "pico/cyw43_arch.h"
#include "lwip/ip_addr.h"
#include "lwip/pbuf.h"
#include "lwip/tcp.h"

enum {
    HTTP_STATE_IDLE = 0,
    HTTP_STATE_CONNECTING,
    HTTP_STATE_AWAITING,
    HTTP_STATE_DONE_OK,
    HTTP_STATE_DONE_ERR,
};

static bool header_value_safe(const char *text) {
    if (text == NULL || text[0] == '\0') return false;
    for (const char *p = text; *p != '\0'; ++p) {
        const unsigned char ch = (unsigned char)*p;
        if (ch == '\r' || ch == '\n' || ch < 0x20u) return false;
    }
    return true;
}

size_t evivor_http_build_request(char *out, size_t cap, const char *host,
                                 uint16_t port, const char *path,
                                 const char *body, const char *api_key) {
    if (out == NULL || cap == 0u) return 0u;
    out[0] = '\0';
    if (!header_value_safe(host) || !header_value_safe(path) ||
        !header_value_safe(api_key) || body == NULL || port == 0u) {
        return 0u;
    }
    /* The request line/header values must not contain whitespace or quotes. */
    for (const char *p = host; *p != '\0'; ++p) {
        if (*p == ' ' || *p == '\t' || *p == '\r' || *p == '\n') return 0u;
    }
    if (path[0] != '/') return 0u;
    for (const char *p = api_key; *p != '\0'; ++p) {
        if (*p == ' ' || *p == '\t' || *p == '\r' || *p == '\n') return 0u;
    }

    const size_t body_len = strlen(body);
    const int written = snprintf(
        out, cap,
        "POST %s HTTP/1.1\r\n"
        "Host: %s:%u\r\n"
        "Authorization: Device %s\r\n"
        "Content-Type: application/json\r\n"
        "Content-Length: %lu\r\n"
        "Connection: close\r\n"
        "\r\n"
        "%s",
        path, host, (unsigned)port, api_key, (unsigned long)body_len, body);
    if (written < 0 || (size_t)written >= cap) {
        out[0] = '\0';
        return 0u;
    }
    return (size_t)written;
}

void evivor_http_init(evivor_http_client_t *client) {
    if (client == NULL) return;
    memset(client, 0, sizeof(*client));
    client->state = HTTP_STATE_IDLE;
}

bool evivor_http_busy(const evivor_http_client_t *client) {
    return client != NULL && client->state != HTTP_STATE_IDLE;
}

static void http_finish_locked(evivor_http_client_t *client) {
    struct tcp_pcb *pcb = client->pcb;
    client->pcb = NULL;
    if (pcb != NULL) {
        tcp_arg(pcb, NULL);
        tcp_recv(pcb, NULL);
        tcp_err(pcb, NULL);
        if (tcp_close(pcb) != ERR_OK) {
            tcp_abort(pcb);
        }
    }
}

static void http_fail(evivor_http_client_t *client, int status_code) {
    client->status_code = status_code;
    client->state = HTTP_STATE_DONE_ERR;
}

/* Parse "HTTP/1.x NNN ..." from the start of the receive buffer. */
static bool parse_status_line(evivor_http_client_t *client) {
    if (client->status_known) return true;
    if (client->rx_len < 12u) return false;
    if (memcmp(client->rx, "HTTP/1.", 7u) != 0) {
        client->state = HTTP_STATE_DONE_ERR;
        client->status_code = 0;
        return false;
    }
    if (client->rx[7] != '0' && client->rx[7] != '1') {
        http_fail(client, 0);
        return false;
    }
    if (client->rx[8] != ' ') {
        http_fail(client, 0);
        return false;
    }
    int code = 0;
    for (size_t i = 9u; i < 12u; ++i) {
        if (client->rx[i] < '0' || client->rx[i] > '9') {
            http_fail(client, 0);
            return false;
        }
        code = code * 10 + (int)(client->rx[i] - '0');
    }
    client->status_known = true;
    client->status_code = code;
    return true;
}

static err_t http_recv_cb(void *arg, struct tcp_pcb *tpcb, struct pbuf *p,
                          err_t err) {
    evivor_http_client_t *client = (evivor_http_client_t *)arg;
    if (client == NULL || client->pcb != tpcb) {
        if (p != NULL) pbuf_free(p);
        return ERR_OK;
    }

    if (client->state != HTTP_STATE_AWAITING &&
        client->state != HTTP_STATE_CONNECTING) {
        if (p != NULL) {
            tcp_recved(tpcb, p->tot_len);
            pbuf_free(p);
        }
        return ERR_OK;
    }

    if (p == NULL) {
        /* Remote closed its side. Decide from whatever status line arrived. */
        client->peer_closed = true;
        if (client->status_known) {
            client->state = (client->status_code >= 200 && client->status_code < 300)
                                ? HTTP_STATE_DONE_OK
                                : HTTP_STATE_DONE_ERR;
        } else {
            http_fail(client, 0);
        }
        return ERR_OK;
    }

    if (err != ERR_OK) {
        tcp_recved(tpcb, p->tot_len);
        pbuf_free(p);
        http_fail(client, 0);
        return ERR_OK;
    }

    tcp_recved(tpcb, p->tot_len);

    if (!client->headers_complete) {
        u16_t total = p->tot_len;
        u16_t offset = 0u;
        while (total > 0u) {
            if (client->rx_len + 1u >= sizeof(client->rx)) {
                http_fail(client, 0);
                pbuf_free(p);
                return ERR_OK;
            }
            const size_t room = sizeof(client->rx) - 1u - client->rx_len;
            u16_t chunk = total;
            if ((size_t)chunk > room) chunk = (u16_t)room;
            if (chunk == 0u) break;
            const u16_t copied = pbuf_copy_partial(p, client->rx + client->rx_len,
                                                   chunk, offset);
            if (copied == 0u) {
                http_fail(client, 0);
                pbuf_free(p);
                return ERR_OK;
            }
            client->rx_len += copied;
            client->rx[client->rx_len] = '\0';
            offset = (u16_t)(offset + copied);
            total = (u16_t)(total - copied);

            if (!parse_status_line(client) && !client->status_known) {
                if (client->state == HTTP_STATE_DONE_ERR) {
                    pbuf_free(p);
                    return ERR_OK;
                }
                continue;
            }
            if (strstr(client->rx, "\r\n\r\n") != NULL) {
                client->headers_complete = true;
                if (client->status_code >= 200 && client->status_code < 300) {
                    client->state = HTTP_STATE_DONE_OK;
                } else {
                    client->state = HTTP_STATE_DONE_ERR;
                }
                break;
            }
        }
    }

    pbuf_free(p);
    return ERR_OK;
}

static void http_err_cb(void *arg, err_t err) {
    evivor_http_client_t *client = (evivor_http_client_t *)arg;
    (void)err;
    if (client == NULL) return;
    /* lwIP has already freed the pcb when the err callback fires. */
    client->pcb = NULL;
    if (client->state == HTTP_STATE_CONNECTING ||
        client->state == HTTP_STATE_AWAITING) {
        http_fail(client, 0);
    }
}

static err_t http_connected_cb(void *arg, struct tcp_pcb *tpcb, err_t err) {
    evivor_http_client_t *client = (evivor_http_client_t *)arg;
    if (client == NULL || client->pcb != tpcb ||
        client->state != HTTP_STATE_CONNECTING) {
        return ERR_OK;
    }
    if (err != ERR_OK) {
        http_fail(client, 0);
        return ERR_OK;
    }
    err_t write_err = tcp_write(tpcb, client->tx, (u16_t)client->tx_len,
                                TCP_WRITE_FLAG_COPY);
    if (write_err == ERR_OK) {
        write_err = tcp_output(tpcb);
    }
    if (write_err != ERR_OK) {
        http_fail(client, 0);
        return ERR_OK;
    }
    client->state = HTTP_STATE_AWAITING;
    return ERR_OK;
}

bool evivor_http_post(evivor_http_client_t *client, const char *host,
                      uint16_t port, const char *path, const char *body,
                      const char *api_key, uint64_t now_ms,
                      evivor_http_done_fn done, void *user) {
    if (client == NULL || client->state != HTTP_STATE_IDLE) return false;
    if (done == NULL) return false;

    const size_t length = evivor_http_build_request(client->tx, sizeof(client->tx),
                                                    host, port, path, body,
                                                    api_key);
    if (length == 0u) return false;

    ip4_addr_t parsed;
    if (!ip4addr_aton(host, &parsed)) return false;
    ip_addr_t address;
    ip_addr_copy_from_ip4(address, parsed);

    client->tx_len = length;
    client->rx_len = 0u;
    client->rx[0] = '\0';
    client->status_code = 0;
    client->status_known = false;
    client->headers_complete = false;
    client->peer_closed = false;
    client->done = done;
    client->user = user;
    client->deadline_ms = now_ms + EVIVOR_HTTP_TIMEOUT_MS;

    bool started = false;
    cyw43_arch_lwip_begin();
    struct tcp_pcb *pcb = tcp_new();
    if (pcb != NULL) {
        client->pcb = pcb;
        client->state = HTTP_STATE_CONNECTING;
        tcp_arg(pcb, client);
        tcp_err(pcb, http_err_cb);
        tcp_recv(pcb, http_recv_cb);
        const err_t connect_err = tcp_connect(pcb, &address, port, http_connected_cb);
        if (connect_err == ERR_OK) {
            started = true;
        } else {
            /* Connection could not even be queued: detach and release. */
            http_finish_locked(client);
            client->state = HTTP_STATE_IDLE;
        }
    }
    cyw43_arch_lwip_end();

    if (!started) {
        client->done = NULL;
        client->user = NULL;
        client->tx_len = 0u;
        return false;
    }
    return true;
}

void evivor_http_step(evivor_http_client_t *client, uint64_t now_ms) {
    if (client == NULL) return;

    bool finished = false;
    bool ok = false;
    int status = 0;
    evivor_http_done_fn done = NULL;
    void *user = NULL;

    cyw43_arch_lwip_begin();
    if (client->state == HTTP_STATE_CONNECTING ||
        client->state == HTTP_STATE_AWAITING) {
        if (now_ms >= client->deadline_ms) {
            http_fail(client, 0);
        }
    }
    if (client->state == HTTP_STATE_DONE_OK ||
        client->state == HTTP_STATE_DONE_ERR) {
        http_finish_locked(client);
        ok = client->state == HTTP_STATE_DONE_OK;
        status = client->status_code;
        done = client->done;
        user = client->user;
        client->done = NULL;
        client->user = NULL;
        client->state = HTTP_STATE_IDLE;
        client->tx_len = 0u;
        client->rx_len = 0u;
        finished = true;
    }
    cyw43_arch_lwip_end();

    if (finished && done != NULL) {
        done(user, ok, status);
    }
}
