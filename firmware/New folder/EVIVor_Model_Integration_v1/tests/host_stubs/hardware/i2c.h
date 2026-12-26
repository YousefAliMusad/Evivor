#ifndef TEST_I2C_H
#define TEST_I2C_H
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#ifndef TEST_PICO_UINT_DEFINED
#define TEST_PICO_UINT_DEFINED
typedef unsigned int uint;
#endif
typedef struct { int unused; } i2c_inst_t;
/* The active EVIVor wiring uses I2C1 (EVIVOR_I2C_PORT == i2c1, GP6/GP7). The two
 * instances are given distinct identities so the host tests assert that the
 * production code drives the configured port rather than the obsolete I2C0
 * wiring (GP4/GP5). */
extern i2c_inst_t test_i2c1;
extern i2c_inst_t test_i2c0;
#define i2c1 (&test_i2c1)
#define i2c0 (&test_i2c0)
uint i2c_init(i2c_inst_t *i2c, uint baudrate);
int i2c_write_timeout_us(i2c_inst_t *i2c, uint8_t address, const uint8_t *data,
                         size_t length, bool nostop, uint timeout_us);
int i2c_read_timeout_us(i2c_inst_t *i2c, uint8_t address, uint8_t *data,
                        size_t length, bool nostop, uint timeout_us);
#endif
