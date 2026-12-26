#ifndef TEST_CYW43_ARCH_H
#define TEST_CYW43_ARCH_H
#include <stdint.h>
#include "lwip/netif.h"

/* Minimal stand-ins for the CYW43 driver constants used by the firmware. The
 * values mirror lib/cyw43-driver/src/cyw43.h and cyw43_ll.h in Pico SDK 2.3.1. */

enum {
    CYW43_ITF_STA,
    CYW43_ITF_AP,
};

#define CYW43_LINK_DOWN    (0)
#define CYW43_LINK_JOIN    (1)
#define CYW43_LINK_NOIP    (2)
#define CYW43_LINK_UP      (3)
#define CYW43_LINK_FAIL    (-1)
#define CYW43_LINK_NONET   (-2)
#define CYW43_LINK_BADAUTH (-3)

#define CYW43_AUTH_OPEN           (0)
#define CYW43_AUTH_WPA_TKIP_PSK   (0x00200002)
#define CYW43_AUTH_WPA2_AES_PSK   (0x00400004)
#define CYW43_AUTH_WPA2_MIXED_PSK (0x00400006)

typedef struct {
    struct netif netif[2];
} cyw43_t;

extern cyw43_t cyw43_state;

int cyw43_arch_init(void);
void cyw43_arch_enable_sta_mode(void);
int cyw43_arch_wifi_connect_async(const char *ssid, const char *pw, uint32_t auth);
int cyw43_tcpip_link_status(cyw43_t *self, int itf);
void cyw43_arch_lwip_begin(void);
void cyw43_arch_lwip_end(void);
#endif
