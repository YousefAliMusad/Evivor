#ifndef EVIVOR_INFERENCE_H
#define EVIVOR_INFERENCE_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef enum {
    EVIVOR_INFERENCE_OK = 0,
    EVIVOR_INFERENCE_NOT_INITIALIZED = -1,
    EVIVOR_INFERENCE_INVALID_INPUT = -2,
    EVIVOR_INFERENCE_RUNTIME_ERROR = -3,
    EVIVOR_INFERENCE_MODEL_MISMATCH = -4
} evivor_inference_status_t;

typedef struct {
    int8_t output_int8;
    float fall_probability;
    bool is_fall;
} evivor_inference_result_t;

/* Initialize TFLite Micro, register only the model's required built-in ops,
 * validate its tensors/quantization, and allocate the fixed tensor arena. */
evivor_inference_status_t evivor_inference_init(void);

/* Input is the 100x6 window AFTER the training-time Z-score normalization. */
evivor_inference_status_t evivor_inference_run_normalized(
    const float *normalized_window, size_t value_count,
    evivor_inference_result_t *result);

/* Input is a RAW 100x6 MPU6050 window in [g,g,g,dps,dps,dps].
 * This function applies the exact training mean/std, then INT8 quantization. */
evivor_inference_status_t evivor_inference_run_raw(
    const float *raw_window, size_t value_count,
    evivor_inference_result_t *result);

size_t evivor_inference_arena_used_bytes(void);
const char *evivor_inference_last_error(void);

#ifdef __cplusplus
}
#endif
#endif
