#ifndef EVIVOR_INFERENCE_STUB_H
#define EVIVOR_INFERENCE_STUB_H

#include <stddef.h>

typedef enum {
    EVIVOR_INFERENCE_NOT_LINKED = 0,
    EVIVOR_INFERENCE_OK = 1,
    EVIVOR_INFERENCE_ERROR = -1
} evivor_inference_status_t;

/* Placeholder for the INT8 TFLite Micro runtime integration milestone. */
evivor_inference_status_t evivor_inference_run(const float *normalized_window,
                                                size_t value_count,
                                                float *fall_score);

#endif /* EVIVOR_INFERENCE_STUB_H */
