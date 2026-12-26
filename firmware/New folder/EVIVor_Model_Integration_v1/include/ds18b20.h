#ifndef EVIVOR_DS18B20_H
#define EVIVOR_DS18B20_H

#include <stdbool.h>
#include <stdint.h>
#include "pico/types.h"

typedef enum {
    DS18B20_OK = 0,
    DS18B20_INIT_ERROR,
    DS18B20_NO_DEVICE,
    DS18B20_CRC_ERROR,
    DS18B20_INVALID_ARGUMENT
} ds18b20_result_t;

ds18b20_result_t ds18b20_init(uint pin);
ds18b20_result_t ds18b20_start_conversion(uint pin);
ds18b20_result_t ds18b20_read_temperature_c(uint pin, float *temperature_c);
ds18b20_result_t ds18b20_decode_scratchpad(const uint8_t scratch[9],
                                            float *temperature_c);
const char *ds18b20_result_name(ds18b20_result_t result);

#endif /* EVIVOR_DS18B20_H */
