#ifndef _LWIPOPTS_H
#define _LWIPOPTS_H

/*
 * lwIP configuration for the EVIVor Pico 2 W hardware target.
 *
 * The Pico SDK intentionally does not ship a default lwipopts.h; every
 * application that enables lwIP has to provide one (the SDK's lwIP core
 * sources include "lwipopts.h" unconditionally from lwip/opt.h).
 *
 * This header is only on the include path of the `evivor` hardware target
 * (see CMakeLists.txt). It is tuned for the
 * pico_cyw43_arch_lwip_threadsafe_background architecture: bare-metal lwIP
 * (NO_SYS=1) with background CYW43 servicing, so no application-side polling
 * of lwIP is required and no sockets/netconn layer is pulled in.
 *
 * Networking debug output is deliberately left disabled so the USB serial
 * console keeps carrying the existing IMU/ML diagnostics without noise.
 */

#define NO_SYS                      1
#define LWIP_SOCKET                 0
#define LWIP_NETCONN                0

/* Use lwIP's own heap (mandatory for the non-polling CYW43 architectures). */
#define MEM_LIBC_MALLOC             0
#define MEM_ALIGNMENT               4
#define MEM_SIZE                    4000

#define MEMP_NUM_TCP_SEG            32
#define MEMP_NUM_ARP_QUEUE          10
#define PBUF_POOL_SIZE              24

#define LWIP_ARP                    1
#define LWIP_ETHERNET               1
#define LWIP_ICMP                   1
#define LWIP_RAW                    1
#define LWIP_IPV4                   1
#define LWIP_IPV6                   0

#define TCP_MSS                     1460
#define TCP_WND                     (8 * TCP_MSS)
#define TCP_SND_BUF                 (8 * TCP_MSS)
#define TCP_SND_QUEUELEN            ((4 * (TCP_SND_BUF) + (TCP_MSS - 1)) / (TCP_MSS))
#define TCP_LISTEN_BACKLOG          1

#define LWIP_NETIF_STATUS_CALLBACK  1
#define LWIP_NETIF_LINK_CALLBACK    1
#define LWIP_NETIF_HOSTNAME         1
#define LWIP_NETIF_TX_SINGLE_PBUF   1

#define LWIP_CHKSUM_ALGORITHM       3

#define LWIP_DHCP                   1
#define DHCP_DOES_ARP_CHECK         0
#define LWIP_DHCP_DOES_ACD_CHECK    0

#define LWIP_DNS                    1
#define LWIP_TCP                    1
#define LWIP_UDP                    1
#define LWIP_TCP_KEEPALIVE          1

#define LWIP_STATS                  0
#define MEM_STATS                   0
#define SYS_STATS                   0
#define MEMP_STATS                  0
#define LINK_STATS                  0

#endif /* _LWIPOPTS_H */
