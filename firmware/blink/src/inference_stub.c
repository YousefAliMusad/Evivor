#include "inference_stub.h"

#include "evivor_config.h"

/*
 * Intentionally does not emit a prediction. The trained model is not connected
 * to TFLite Micro yet, so returning a fabricated fall score would be unsafe.
 */
evivor_inference_status_t evivor_inference_run(const float *normalized_window,
                                                size_t value_count,
                                                float *fall_score) {
    (void)normalized_window;
    (void)value_count;
    if (fall_score != NULL) *fall_score = 0.0f;
    return EVIVOR_INFERENCE_NOT_LINKED;
}
