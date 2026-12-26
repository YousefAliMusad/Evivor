#ifndef TEST_LWIP_PBUF_H
#define TEST_LWIP_PBUF_H
#include <stdint.h>
struct pbuf {
    uint16_t tot_len;
    uint16_t len;
    const void *payload;
};
uint16_t pbuf_copy_partial(const struct pbuf *p, void *dataptr, uint16_t len,
                           uint16_t offset);
uint8_t pbuf_free(struct pbuf *p);
#endif
