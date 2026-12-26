#ifndef EVIVOR_DS18B20_H
#define EVIVOR_DS18B20_H

#include <stdbool.h>
#include <stdint.h>
#include "pico/types.h"

void ds18b20_init(uint pin);
bool ds18b20_start_conversion(uint pin);
bool ds18b20_read_temperature_c(uint pin, float *temperature_c);

#endif /* EVIVOR_DS18B20_H */
