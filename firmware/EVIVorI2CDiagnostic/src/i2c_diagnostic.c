#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>

#include "pico/stdlib.h"
#include "pico/stdio_usb.h"
#include "hardware/i2c.h"
#include "hardware/gpio.h"

#define EVIVOR_I2C_PORT       i2c0
#define EVIVOR_I2C_SDA_PIN    4u   /* GP4, physical pin 6 */
#define EVIVOR_I2C_SCL_PIN    5u   /* GP5, physical pin 7 */

#define MPU6050_ADDRESS       0x68u
#define MPU6050_WHO_AM_I_REG  0x75u
#define MPU6050_WHO_AM_I_ID   0x68u

#define MAX30102_ADDRESS      0x57u
#define MAX30102_PART_ID_REG  0xFFu
#define MAX30102_PART_ID      0x15u

#define I2C_TRANSACTION_TIMEOUT_US 100000u

static bool read_register_with_timeout(i2c_inst_t *i2c, uint8_t address,
                                       uint8_t reg, uint8_t *value) {
    if (value == NULL) return false;

    int written = i2c_write_timeout_us(i2c, address, &reg, 1, true,
                                       I2C_TRANSACTION_TIMEOUT_US);
    if (written != 1) return false;

    int read = i2c_read_timeout_us(i2c, address, value, 1, false,
                                   I2C_TRANSACTION_TIMEOUT_US);
    return read == 1;
}

static void configure_bus(uint baudrate) {
    i2c_deinit(EVIVOR_I2C_PORT);
    i2c_init(EVIVOR_I2C_PORT, baudrate);
    gpio_set_function(EVIVOR_I2C_SDA_PIN, GPIO_FUNC_I2C);
    gpio_set_function(EVIVOR_I2C_SCL_PIN, GPIO_FUNC_I2C);
    gpio_pull_up(EVIVOR_I2C_SDA_PIN);
    gpio_pull_up(EVIVOR_I2C_SCL_PIN);
    sleep_ms(20);
}

static void test_mpu6050(void) {
    uint8_t id = 0;
    bool ok = read_register_with_timeout(EVIVOR_I2C_PORT, MPU6050_ADDRESS,
                                         MPU6050_WHO_AM_I_REG, &id);
    if (!ok) {
        printf("MPU6050 @ 0x%02X: NO VALID REGISTER READ (NACK or timeout)\r\n",
               MPU6050_ADDRESS);
        stdio_flush();
        return;
    }
    printf("MPU6050 @ 0x%02X: WHO_AM_I=0x%02X, expected=0x%02X: %s\r\n",
           MPU6050_ADDRESS, id, MPU6050_WHO_AM_I_ID,
           ((id & 0x7Eu) == MPU6050_WHO_AM_I_ID) ? "IDENTITY MATCH" : "IDENTITY MISMATCH");
    stdio_flush();
}

static void test_max30102(void) {
    uint8_t id = 0;
    bool ok = read_register_with_timeout(EVIVOR_I2C_PORT, MAX30102_ADDRESS,
                                         MAX30102_PART_ID_REG, &id);
    if (!ok) {
        printf("MAX30102 @ 0x%02X: NO VALID REGISTER READ (NACK or timeout)\r\n",
               MAX30102_ADDRESS);
        stdio_flush();
        return;
    }
    printf("MAX30102 @ 0x%02X: PART_ID=0x%02X, expected=0x%02X: %s\r\n",
           MAX30102_ADDRESS, id, MAX30102_PART_ID,
           id == MAX30102_PART_ID ? "IDENTITY MATCH" : "IDENTITY MISMATCH");
    stdio_flush();
}

static void run_scan(uint baudrate) {
    configure_bus(baudrate);

    printf("\r\nI2C TEST START | bus=i2c0 | SDA=GP%u/pin6 | SCL=GP%u/pin7 | speed=%lu Hz\r\n",
           EVIVOR_I2C_SDA_PIN, EVIVOR_I2C_SCL_PIN, (unsigned long)baudrate);
    printf("BUS LEVELS | SDA=%u | SCL=%u\r\n",
           gpio_get(EVIVOR_I2C_SDA_PIN), gpio_get(EVIVOR_I2C_SCL_PIN));
    stdio_flush();

    test_mpu6050();
    test_max30102();
    printf("I2C TEST END | speed=%lu Hz\r\n", (unsigned long)baudrate);
    stdio_flush();
}

int main(void) {
    bool stdio_ready = stdio_init_all();
    sleep_ms(250);

    printf("EVIVOR I2C DIAGNOSTIC BOOTED | Pico 2 W / RP2350 | stdio=%s\r\n",
           stdio_ready ? "OK" : "FAILED");
    printf("USB CDC connected=%s | expected MPU6050=0x68/ID 0x68 | MAX30102=0x57/ID 0x15\r\n",
           stdio_usb_connected() ? "YES" : "NO");
    stdio_flush();

    uint32_t cycles = 0;
    while (true) {
        printf("HEARTBEAT | diagnostic running | cycle=%lu | USB CDC=%s\r\n",
               (unsigned long)cycles++, stdio_usb_connected() ? "CONNECTED" : "WAITING");
        stdio_flush();

        run_scan(100000u);
        run_scan(400000u);

        printf("NEXT CYCLE IN 2 SECONDS\r\n");
        stdio_flush();
        sleep_ms(2000);
    }
}
