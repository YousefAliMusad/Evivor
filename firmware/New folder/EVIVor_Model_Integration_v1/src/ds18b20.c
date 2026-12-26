#include "ds18b20.h"

#include "hardware/gpio.h"
#include "hardware/sync.h"
#include "pico/stdlib.h"

#define OW_SKIP_ROM       0xCCu
#define OW_CONVERT_T      0x44u
#define OW_READ_SCRATCH   0xBEu
#define DS18B20_CONVERSION_MS 750u /* default 12-bit conversion */

static void release_bus(uint pin) {
    gpio_set_dir(pin, GPIO_IN); /* external 4.7k pull-up returns line high */
}

static bool onewire_reset(uint pin) {
    gpio_set_dir(pin, GPIO_OUT);
    gpio_put(pin, 0);
    busy_wait_us_32(480);
    release_bus(pin);
    busy_wait_us_32(70);
    bool present = (gpio_get(pin) == 0);
    busy_wait_us_32(410);
    return present;
}

static void onewire_write_bit(uint pin, bool bit) {
    uint32_t irq_state = save_and_disable_interrupts();
    gpio_set_dir(pin, GPIO_OUT);
    gpio_put(pin, 0);
    if (bit) {
        busy_wait_us_32(6);
        release_bus(pin);
        busy_wait_us_32(64);
    } else {
        busy_wait_us_32(60);
        release_bus(pin);
        busy_wait_us_32(10);
    }
    restore_interrupts(irq_state);
}

static bool onewire_read_bit(uint pin) {
    uint32_t irq_state = save_and_disable_interrupts();
    gpio_set_dir(pin, GPIO_OUT);
    gpio_put(pin, 0);
    busy_wait_us_32(3);
    release_bus(pin);
    busy_wait_us_32(10);
    bool bit = gpio_get(pin) != 0;
    busy_wait_us_32(53);
    restore_interrupts(irq_state);
    return bit;
}

static void onewire_write_byte(uint pin, uint8_t value) {
    for (unsigned i = 0; i < 8; ++i) {
        onewire_write_bit(pin, (value & (1u << i)) != 0);
    }
}

static uint8_t onewire_read_byte(uint pin) {
    uint8_t value = 0;
    for (unsigned i = 0; i < 8; ++i) {
        if (onewire_read_bit(pin)) value |= (uint8_t)(1u << i);
    }
    return value;
}

ds18b20_result_t ds18b20_init(uint pin) {
    if (pin >= NUM_BANK0_GPIOS) return DS18B20_INIT_ERROR;
    gpio_init(pin);
    gpio_disable_pulls(pin);
    release_bus(pin);
    return DS18B20_OK;
}

ds18b20_result_t ds18b20_start_conversion(uint pin) {
    if (!onewire_reset(pin)) return DS18B20_NO_DEVICE;
    onewire_write_byte(pin, OW_SKIP_ROM); /* assumes exactly one sensor on this bus */
    onewire_write_byte(pin, OW_CONVERT_T);
    return DS18B20_OK;
}

ds18b20_result_t ds18b20_read_temperature_c(uint pin, float *temperature_c) {
    if (temperature_c == NULL) return DS18B20_INVALID_ARGUMENT;
    if (!onewire_reset(pin)) return DS18B20_NO_DEVICE;
    onewire_write_byte(pin, OW_SKIP_ROM);
    onewire_write_byte(pin, OW_READ_SCRATCH);

    uint8_t scratch[9];
    for (unsigned i = 0; i < sizeof(scratch); ++i) scratch[i] = onewire_read_byte(pin);
    return ds18b20_decode_scratchpad(scratch, temperature_c);
}
