#include "max30102.h"

#include "pico/stdlib.h"

#define MAX30102_REG_INT_STATUS1 0x00u
#define MAX30102_REG_FIFO_WR_PTR 0x04u
#define MAX30102_REG_OVF_COUNTER 0x05u
#define MAX30102_REG_FIFO_RD_PTR 0x06u
#define MAX30102_REG_FIFO_DATA   0x07u
#define MAX30102_REG_FIFO_CONFIG 0x08u
#define MAX30102_REG_MODE_CONFIG 0x09u
#define MAX30102_REG_SPO2_CONFIG 0x0Au
#define MAX30102_REG_LED1_PA     0x0Cu
#define MAX30102_REG_LED2_PA     0x0Du
#define MAX30102_REG_PART_ID     0xFFu

static bool write_reg(i2c_inst_t *i2c, uint8_t address, uint8_t reg, uint8_t value) {
    uint8_t data[2] = {reg, value};
    return i2c_write_blocking(i2c, address, data, sizeof(data), false) == (int)sizeof(data);
}

static bool read_reg(i2c_inst_t *i2c, uint8_t address, uint8_t reg, uint8_t *value) {
    if (i2c_write_blocking(i2c, address, &reg, 1, true) != 1) return false;
    return i2c_read_blocking(i2c, address, value, 1, false) == 1;
}

static uint32_t read_u18(const uint8_t *p) {
    return ((((uint32_t)p[0] << 16) | ((uint32_t)p[1] << 8) | p[2]) & 0x03FFFFu);
}

static void clear_fifo(i2c_inst_t *i2c, uint8_t address) {
    (void)write_reg(i2c, address, MAX30102_REG_FIFO_WR_PTR, 0);
    (void)write_reg(i2c, address, MAX30102_REG_OVF_COUNTER, 0);
    (void)write_reg(i2c, address, MAX30102_REG_FIFO_RD_PTR, 0);
}

bool max30102_init(i2c_inst_t *i2c, uint8_t address) {
    uint8_t part_id = 0;
    if (!read_reg(i2c, address, MAX30102_REG_PART_ID, &part_id)) return false;
    if (part_id != 0x15u) return false;

    if (!write_reg(i2c, address, MAX30102_REG_MODE_CONFIG, 0x40u)) return false; /* reset */
    sleep_ms(100);

    clear_fifo(i2c, address);

    /* Four-sample averaging, FIFO rollover enabled, almost-full threshold 15. */
    if (!write_reg(i2c, address, MAX30102_REG_FIFO_CONFIG, 0x5Fu)) return false;
    /* SpO2 mode, 4096 nA ADC range, 100 samples/s, 411 us LED pulse width. */
    if (!write_reg(i2c, address, MAX30102_REG_SPO2_CONFIG, 0x27u)) return false;
    /* Modest initial LED current; adjust only after checking the sensor/module. */
    if (!write_reg(i2c, address, MAX30102_REG_LED1_PA, 0x24u)) return false; /* red */
    if (!write_reg(i2c, address, MAX30102_REG_LED2_PA, 0x24u)) return false; /* IR */
    if (!write_reg(i2c, address, MAX30102_REG_MODE_CONFIG, 0x03u)) return false; /* SpO2 */

    uint8_t ignored = 0;
    (void)read_reg(i2c, address, MAX30102_REG_INT_STATUS1, &ignored);
    return true;
}

int max30102_read_fifo(i2c_inst_t *i2c, uint8_t address,
                       max30102_sample_t *samples, size_t capacity) {
    if (samples == NULL || capacity == 0) return -1;

    uint8_t wr = 0, rd = 0;
    if (!read_reg(i2c, address, MAX30102_REG_FIFO_WR_PTR, &wr) ||
        !read_reg(i2c, address, MAX30102_REG_FIFO_RD_PTR, &rd)) return -1;

    size_t available = (size_t)((wr - rd) & 0x1Fu);
    if (available > capacity) available = capacity;

    for (size_t i = 0; i < available; ++i) {
        uint8_t reg = MAX30102_REG_FIFO_DATA;
        uint8_t raw[6];
        if (i2c_write_blocking(i2c, address, &reg, 1, true) != 1) return (i == 0) ? -1 : (int)i;
        if (i2c_read_blocking(i2c, address, raw, sizeof(raw), false) != (int)sizeof(raw))
            return (i == 0) ? -1 : (int)i;
        samples[i].red = read_u18(&raw[0]);
        samples[i].ir = read_u18(&raw[3]);
    }

    return (int)available;
}
