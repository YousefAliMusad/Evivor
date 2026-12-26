#pragma once

#include <cstdint>

namespace evivor {

constexpr int kWindowSamples = 100;
constexpr int kSensorChannels = 6;
constexpr int kSamplingRateHz = 50;
constexpr int kWindowDurationSeconds = 2;

constexpr float kInputScale = 0.276447743177f;
constexpr int32_t kInputZeroPoint = 9;

constexpr float kOutputScale = 0.00390625f;
constexpr int32_t kOutputZeroPoint = -128;

constexpr float kDecisionThreshold = 0.90625f;
constexpr int8_t kDecisionThresholdInt8 = 104;

constexpr float kNormalizationMean[6] = {
    0.005250849295f, -0.8622376323f, -0.1442510188f, -0.6488369703f, 2.306581974f, -0.3095928729f
};

constexpr float kNormalizationStd[6] = {
    0.3267999887f, 0.5369825959f, 0.4201913476f, 43.05138016f, 33.04637527f, 27.80694199f
};

}  // namespace evivor
