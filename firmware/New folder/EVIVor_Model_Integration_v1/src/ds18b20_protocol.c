#include "ds18b20.h"

#include <stddef.h>

static uint8_t dallas_crc8(const uint8_t *data, unsigned length) {
    uint8_t crc = 0;
    for (unsigned i = 0; i < length; ++i) {
        uint8_t in = data[i];
        for (unsigned bit = 0; bit < 8; ++bit) {
            uint8_t mix = (uint8_t)((crc ^ in) & 0x01u);
            crc >>= 1;
            if (mix) crc ^= 0x8Cu;
            in >>= 1;
        }
    }
    return crc;
}

ds18b20_result_t ds18b20_decode_scratchpad(const uint8_t scratch[9],
                                            float *temperature_c) {
    if (scratch == NULL || temperature_c == NULL) {
        return DS18B20_INVALID_ARGUMENT;
    }
    if (dallas_crc8(scratch, 8) != scratch[8]) {
        return DS18B20_CRC_ERROR;
    }

    int16_t raw = (int16_t)(((uint16_t)scratch[1] << 8) | scratch[0]);
    *temperature_c = (float)raw / 16.0f;
    return DS18B20_OK;
}

const char *ds18b20_result_name(ds18b20_result_t result) {
    switch (result) {
        case DS18B20_OK: return "OK";
        case DS18B20_INIT_ERROR: return "INIT_ERROR";
        case DS18B20_NO_DEVICE: return "NO_DEVICE";
        case DS18B20_CRC_ERROR: return "CRC_ERROR";
        case DS18B20_INVALID_ARGUMENT: return "INVALID_ARGUMENT";
        default: return "UNKNOWN";
    }
}
