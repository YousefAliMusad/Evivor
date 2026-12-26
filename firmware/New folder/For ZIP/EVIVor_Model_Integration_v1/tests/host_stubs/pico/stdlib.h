#ifndef TEST_STDLIB_H
#define TEST_STDLIB_H
#include <stdint.h>
#include "pico/time.h"
#define GPIO_FUNC_I2C 3u
void stdio_init_all(void);
void sleep_ms(uint32_t milliseconds);
uint64_t time_us_64(void);
void tight_loop_contents(void);
void gpio_set_function(unsigned int pin, unsigned int function);
void gpio_pull_up(unsigned int pin);
#endif
