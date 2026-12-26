#ifndef TEST_LWIP_NETIF_H
#define TEST_LWIP_NETIF_H
#include "lwip/ip4_addr.h"
struct netif {
    ip4_addr_t ip_addr;
};
const ip4_addr_t *netif_ip4_addr(const struct netif *netif);
#endif
