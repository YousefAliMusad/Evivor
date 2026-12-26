#include <stdint.h>
#include <stdio.h>

#include "pico/stdlib.h"
#include "pico/stdio_usb.h"

int main(void) {
    bool stdio_ready = stdio_init_all();
    sleep_ms(250);

    uint32_t counter = 0;
    while (true) {
        printf("EVIVOR_USB_SERIAL_TEST | board=Pico2W/RP2350 | stdio_init=%s | heartbeat=%lu | usb_cdc=%s\r\n",
               stdio_ready ? "OK" : "FAILED",
               (unsigned long)counter++,
               stdio_usb_connected() ? "CONNECTED" : "WAITING_FOR_HOST");
        stdio_flush();
        sleep_ms(1000);
    }
}
