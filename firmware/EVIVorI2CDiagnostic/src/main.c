#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>

#include "pico/stdlib.h"
#include "hardware/i2c.h"
#include "hardware/gpio.h"

/* These values are taken from the uploaded EVIVor firmware configuration. */
#define EVIVOR_I2C_PORT       i2c0
#define EVIVOR_I2C_SDA_PIN    4u   /* GP4, physical pin 6 */
#define EVIVOR_I2C_SCL_PIN    5u   /* GP5, physical pin 7 */

#define MPU6050_ADDRESS       0x68u
#define MPU6050_WHO_AM_I_REG  0x75u
#define MPU6050_WHO_AM_I_ID   0x68u

#define MAX30102_ADDRESS      0x57u
#define MAX30102_PART_ID_REG  0xFFu
#define MAX30102_PART_ID      0x15u

static bool read_register(i2c_inst_t *i2c, uint8_t address,
                          uint8_t reg, uint8_t *value) {
    if (value == NULL) return false;

    int written = i2c_write_blocking(i2c, address, &reg, 1, true);
    if (written != 1) return false;

    int read = i2c_read_blocking(i2c, address, value, 1, false);
    return read == 1;
}

static void configure_bus(uint baudrate) {
    i2c_init(EVIVOR_I2C_PORT, baudrate);
    gpio_set_function(EVIVOR_I2C_SDA_PIN, GPIO_FUNC_I2C);
    gpio_set_function(EVIVOR_I2C_SCL_PIN, GPIO_FUNC_I2C);

    /* Internal pull-ups are enabled for diagnosis. Breakout-board or external
       pull-ups may still be required for reliable I2C electrical levels. */
    gpio_pull_up(EVIVOR_I2C_SDA_PIN);
    gpio_pull_up(EVIVOR_I2C_SCL_PIN);
    sleep_ms(50);
}

static void test_mpu6050(void) {
    uint8_t id = 0;
    if (!read_register(EVIVOR_I2C_PORT, MPU6050_ADDRESS,
                       MPU6050_WHO_AM_I_REG, &id)) {
        printf("MPU6050 @ 0x%02X: READ FAILED (no ACK or register read failed)\n",
               MPU6050_ADDRESS);
        return;
    }

    printf("MPU6050 @ 0x%02X: ACK, WHO_AM_I=0x%02X, expected=0x%02X: %s\n",
           MPU6050_ADDRESS, id, MPU6050_WHO_AM_I_ID,
           ((id & 0x7Eu) == MPU6050_WHO_AM_I_ID) ? "IDENTITY MATCH" : "IDENTITY MISMATCH");
}

static void test_max30102(void) {
    uint8_t id = 0;
    if (!read_register(EVIVOR_I2C_PORT, MAX30102_ADDRESS,
                       MAX30102_PART_ID_REG, &id)) {
        printf("MAX30102 @ 0x%02X: READ FAILED (no ACK or register read failed)\n",
               MAX30102_ADDRESS);
        return;
    }

    printf("MAX30102 @ 0x%02X: ACK, PART_ID=0x%02X, expected=0x%02X: %s\n",
           MAX30102_ADDRESS, id, MAX30102_PART_ID,
           (id == MAX30102_PART_ID) ? "IDENTITY MATCH" : "IDENTITY MISMATCH");
}

static void run_scan(uint baudrate) {
    configure_bus(baudrate);

    printf("\n==================================================\n");
    printf("I2C diagnostic: i2c0, SDA=GP%u (physical 6), SCL=GP%u (physical 7)\n",
           EVIVOR_I2C_SDA_PIN, EVIVOR_I2C_SCL_PIN);
    printf("Bus speed: %lu Hz | SDA level=%u | SCL level=%u\n",
           (unsigned long)baudrate,
           gpio_get(EVIVOR_I2C_SDA_PIN), gpio_get(EVIVOR_I2C_SCL_PIN));

    test_mpu6050();
    test_max30102();
    printf("==================================================\n");
}

int main(void) {
    stdio_init_all();
    sleep_ms(1800);

    printf("EVIVor I2C hardware diagnostic - Pico 2 W / RP2350\n");
    printf("Tests only the configured sensor identity registers.\n");
    printf("Expected MPU6050 WHO_AM_I: 0x68 at address 0x68\n");
    printf("Expected MAX30102 PART_ID: 0x15 at address 0x57\n");
    printf("No sensor registers are written by this diagnostic.\n");

    while (true) {
        run_scan(100000u);
        run_scan(400000u);
        sleep_ms(2000);
    }
}
