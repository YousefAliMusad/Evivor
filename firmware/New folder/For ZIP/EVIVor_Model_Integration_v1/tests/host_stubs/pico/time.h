#ifndef TEST_TIME_H
#define TEST_TIME_H
#include <stdint.h>
typedef struct { uint64_t value; } absolute_time_t;
absolute_time_t get_absolute_time(void);
absolute_time_t delayed_by_ms(absolute_time_t time, uint32_t delay_ms);
int64_t absolute_time_diff_us(absolute_time_t from, absolute_time_t to);
uint32_t to_ms_since_boot(absolute_time_t t);
#endif
