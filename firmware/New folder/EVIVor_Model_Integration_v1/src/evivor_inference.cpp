#include "evivor_inference.h"

#include <cmath>
#include <cstdint>
#include <cstring>
#include <new>

#include "evivor_model_config.h"
#include "evivor_model_data.h"
#include "tensorflow/lite/micro/micro_interpreter.h"
#include "tensorflow/lite/micro/micro_mutable_op_resolver.h"
#include "tensorflow/lite/schema/schema_generated.h"

namespace {
constexpr size_t kInputValues =
    static_cast<size_t>(evivor::kWindowSamples * evivor::kSensorChannels);
constexpr size_t kTensorArenaBytes = 96u * 1024u;

alignas(16) static uint8_t g_tensor_arena[kTensorArenaBytes];
alignas(tflite::MicroInterpreter)
static uint8_t g_interpreter_storage[sizeof(tflite::MicroInterpreter)];
static tflite::MicroMutableOpResolver<7> g_resolver;
static tflite::MicroInterpreter *g_interpreter = nullptr;
static TfLiteTensor *g_input = nullptr;
static TfLiteTensor *g_output = nullptr;
static size_t g_arena_used = 0;
static bool g_initialized = false;
static const char *g_last_error = "not_initialized";

bool register_required_ops() {
    if (g_resolver.AddExpandDims() != kTfLiteOk) { g_last_error = "register_expand_dims_failed"; return false; }
    if (g_resolver.AddConv2D() != kTfLiteOk) { g_last_error = "register_conv_2d_failed"; return false; }
    if (g_resolver.AddReshape() != kTfLiteOk) { g_last_error = "register_reshape_failed"; return false; }
    if (g_resolver.AddMaxPool2D() != kTfLiteOk) { g_last_error = "register_max_pool_2d_failed"; return false; }
    if (g_resolver.AddMean() != kTfLiteOk) { g_last_error = "register_mean_failed"; return false; }
    if (g_resolver.AddFullyConnected() != kTfLiteOk) { g_last_error = "register_fully_connected_failed"; return false; }
    if (g_resolver.AddLogistic() != kTfLiteOk) { g_last_error = "register_logistic_failed"; return false; }
    return true;
}

bool tensor_shape_is(const TfLiteTensor *tensor, int rank,
                     const int *expected) {
    if (tensor == nullptr || tensor->dims == nullptr ||
        tensor->dims->size != rank) return false;
    for (int i = 0; i < rank; ++i) {
        if (tensor->dims->data[i] != expected[i]) return false;
    }
    return true;
}

int8_t quantize_int8(float value) {
    // nearbyintf follows the default round-to-nearest, ties-to-even mode,
    // matching NumPy's np.rint used by the Colab export/replay pipeline.
    float q = static_cast<float>(std::nearbyint(value / evivor::kInputScale +
                         static_cast<float>(evivor::kInputZeroPoint)));
    if (q < -128.0f) q = -128.0f;
    if (q > 127.0f) q = 127.0f;
    return static_cast<int8_t>(q);
}

}  // namespace

extern "C" evivor_inference_status_t evivor_inference_init(void) {
    if (g_initialized) return EVIVOR_INFERENCE_OK;

    if (g_evivor_model_data_len < 8u) {
        g_last_error = "model_data_too_small";
        return EVIVOR_INFERENCE_MODEL_MISMATCH;
    }

    const tflite::Model *model = tflite::GetModel(g_evivor_model_data);
    if (model == nullptr || model->version() != TFLITE_SCHEMA_VERSION) {
        g_last_error = "model_schema_version_mismatch";
        return EVIVOR_INFERENCE_MODEL_MISMATCH;
    }

    if (!register_required_ops()) {
        return EVIVOR_INFERENCE_RUNTIME_ERROR;
    }

    g_interpreter = new (g_interpreter_storage) tflite::MicroInterpreter(
        model, g_resolver, g_tensor_arena, sizeof(g_tensor_arena));

    if (g_interpreter->initialization_status() != kTfLiteOk) {
        g_last_error = "interpreter_initialization_failed";
        g_interpreter = nullptr;
        return EVIVOR_INFERENCE_RUNTIME_ERROR;
    }
    if (g_interpreter->AllocateTensors() != kTfLiteOk) {
        g_last_error = "allocate_tensors_failed_check_arena_or_kernel_support";
        g_interpreter = nullptr;
        return EVIVOR_INFERENCE_RUNTIME_ERROR;
    }

    g_input = g_interpreter->input(0);
    g_output = g_interpreter->output(0);

    const int expected_input_shape[] = {1, 100, 6};
    const int expected_output_shape[] = {1, 1};
    if (g_input == nullptr || g_output == nullptr ||
        g_input->type != kTfLiteInt8 || g_output->type != kTfLiteInt8 ||
        !tensor_shape_is(g_input, 3, expected_input_shape) ||
        !tensor_shape_is(g_output, 2, expected_output_shape)) {
        g_last_error = "input_output_tensor_shape_or_type_mismatch";
        g_interpreter = nullptr;
        g_input = nullptr;
        g_output = nullptr;
        return EVIVOR_INFERENCE_MODEL_MISMATCH;
    }

    // Cross-check the actual TFLite tensor metadata against the exported config.
    if (std::fabs(g_input->params.scale - evivor::kInputScale) > 1.0e-6f ||
        g_input->params.zero_point != evivor::kInputZeroPoint ||
        std::fabs(g_output->params.scale - evivor::kOutputScale) > 1.0e-7f ||
        g_output->params.zero_point != evivor::kOutputZeroPoint) {
        g_last_error = "tensor_quantization_metadata_mismatch";
        g_interpreter = nullptr;
        g_input = nullptr;
        g_output = nullptr;
        return EVIVOR_INFERENCE_MODEL_MISMATCH;
    }

    g_arena_used = g_interpreter->arena_used_bytes();
    g_last_error = "none";
    g_initialized = true;
    return EVIVOR_INFERENCE_OK;
}

extern "C" evivor_inference_status_t evivor_inference_run_normalized(
    const float *normalized_window, size_t value_count,
    evivor_inference_result_t *result) {
    if (!g_initialized || g_interpreter == nullptr || g_input == nullptr ||
        g_output == nullptr) return EVIVOR_INFERENCE_NOT_INITIALIZED;
    if (normalized_window == nullptr || result == nullptr ||
        value_count != kInputValues) return EVIVOR_INFERENCE_INVALID_INPUT;

    int8_t *input_data = g_input->data.int8;
    for (size_t i = 0; i < kInputValues; ++i) {
        if (!std::isfinite(normalized_window[i]))
            return EVIVOR_INFERENCE_INVALID_INPUT;
        input_data[i] = quantize_int8(normalized_window[i]);
    }

    if (g_interpreter->Invoke() != kTfLiteOk) {
        return EVIVOR_INFERENCE_RUNTIME_ERROR;
    }

    const int8_t output_q = g_output->data.int8[0];
    float probability =
        (static_cast<int32_t>(output_q) - evivor::kOutputZeroPoint) *
        evivor::kOutputScale;
    if (probability < 0.0f) probability = 0.0f;
    if (probability > 1.0f) probability = 1.0f;

    result->output_int8 = output_q;
    result->fall_probability = probability;
    result->is_fall = output_q >= evivor::kDecisionThresholdInt8;
    return EVIVOR_INFERENCE_OK;
}

extern "C" evivor_inference_status_t evivor_inference_run_raw(
    const float *raw_window, size_t value_count,
    evivor_inference_result_t *result) {
    if (raw_window == nullptr || result == nullptr ||
        value_count != kInputValues) return EVIVOR_INFERENCE_INVALID_INPUT;

    // Keep the 100x6 order [ax, ay, az, gx, gy, gz] exactly as in Colab.
    static float normalized[kInputValues];
    for (size_t row = 0; row < evivor::kWindowSamples; ++row) {
        for (size_t channel = 0; channel < evivor::kSensorChannels; ++channel) {
            const size_t index = row * evivor::kSensorChannels + channel;
            const float raw = raw_window[index];
            if (!std::isfinite(raw)) return EVIVOR_INFERENCE_INVALID_INPUT;
            normalized[index] =
                (raw - evivor::kNormalizationMean[channel]) /
                evivor::kNormalizationStd[channel];
        }
    }
    return evivor_inference_run_normalized(normalized, kInputValues, result);
}

extern "C" size_t evivor_inference_arena_used_bytes(void) {
    return g_arena_used;
}

extern "C" const char *evivor_inference_last_error(void) {
    return g_last_error;
}
