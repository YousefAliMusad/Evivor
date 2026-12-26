#ifndef EVIVOR_MAX30102_H
#define EVIVOR_MAX30102_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include "hardware/i2c.h"

typedef struct {
    uint32_t red;
    uint32_t ir;
} max30102_sample_t;

bool max30102_init(i2c_inst_t *i2c, uint8_t address);
int max30102_read_fifo(i2c_inst_t *i2c, uint8_t address,
                       max30102_sample_t *samples, size_t capacity);

#endif /* EVIVOR_MAX30102_H */
