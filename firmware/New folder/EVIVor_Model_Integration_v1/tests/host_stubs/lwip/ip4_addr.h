#ifndef TEST_LWIP_IP4_ADDR_H
#define TEST_LWIP_IP4_ADDR_H
#include <stdint.h>
typedef struct ip4_addr {
    uint32_t addr;
} ip4_addr_t;
char *ip4addr_ntoa(const ip4_addr_t *addr);
int ip4addr_aton(const char *cp, ip4_addr_t *addr);
#endif
