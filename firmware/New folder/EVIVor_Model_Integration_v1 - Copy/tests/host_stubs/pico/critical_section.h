#ifndef TEST_CRITICAL_SECTION_H
#define TEST_CRITICAL_SECTION_H
typedef struct { int held; } critical_section_t;
void critical_section_init(critical_section_t *section);
void critical_section_enter_blocking(critical_section_t *section);
void critical_section_exit(critical_section_t *section);
#endif
