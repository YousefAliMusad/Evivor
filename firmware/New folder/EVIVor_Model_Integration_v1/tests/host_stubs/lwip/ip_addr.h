#ifndef TEST_LWIP_IP_ADDR_H
#define TEST_LWIP_IP_ADDR_H
#include "lwip/ip4_addr.h"
typedef ip4_addr_t ip_addr_t;
#define ip_addr_copy_from_ip4(dest, src) do { (dest) = (src); } while (0)
#endif
