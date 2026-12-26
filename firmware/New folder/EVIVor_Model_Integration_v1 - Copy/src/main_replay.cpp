#include <cstdio>
#include <cstdlib>
#include <cstdint>

#include "pico/stdlib.h"
#include "pico/stdio_usb.h"

#include "evivor_inference.h"
#include "evivor_validation_replay.h"

int main() {
    stdio_init_all();
    // Wait until the host opens the USB Serial Monitor (CDC DTR).
    while (!stdio_usb_connected()) {
        sleep_ms(10);
    }
    sleep_ms(100);

    printf("\r\nEVIVOR MODEL REPLAY TEST | Pico 2 W / RP2350\r\n");
    printf("No sensors required. Using 8 raw SisFall validation windows.\r\n");
    printf("Input: 100 samples x 6 channels | 50 Hz | 2 seconds\r\n");
    fflush(stdout);

    const evivor_inference_status_t init_status = evivor_inference_init();
    if (init_status != EVIVOR_INFERENCE_OK) {
        printf("MODEL_INIT_FAILED | status=%d | reason=%s\r\n",
               static_cast<int>(init_status), evivor_inference_last_error());
        fflush(stdout);
        while (true) { sleep_ms(1000); }
    }

    printf("MODEL_READY | tensor_arena_used=%lu bytes\r\n",
           static_cast<unsigned long>(evivor_inference_arena_used_bytes()));
    printf("index,actual_label,expected_q,actual_q,expected_class,actual_class,probability,q_match,prediction_match\r\n");
    fflush(stdout);

    unsigned prediction_passed = 0;
    unsigned output_within_1 = 0;
    unsigned exact_outputs = 0;
    for (size_t i = 0; i < EVIVOR_REPLAY_COUNT; ++i) {
        evivor_inference_result_t result = {};
        const float *raw = &evivor_replay_raw[i][0][0];
        const evivor_inference_status_t status = evivor_inference_run_raw(
            raw, EVIVOR_REPLAY_SAMPLES * EVIVOR_REPLAY_CHANNELS, &result);

        if (status != EVIVOR_INFERENCE_OK) {
            printf("%u,ERROR,%d,ERROR,ERROR,ERROR,ERROR,0,0\r\n",
                   static_cast<unsigned>(i), static_cast<int>(status));
            fflush(stdout);
            continue;
        }

        const int expected_q = static_cast<int>(evivor_replay_expected_output_q[i]);
        const int actual_q = static_cast<int>(result.output_int8);
        const bool q_match = (actual_q == expected_q);
        const bool prediction_match =
            (static_cast<uint8_t>(result.is_fall ? 1 : 0) ==
             evivor_replay_expected_prediction[i]);
        const char *actual_class = result.is_fall ? "FALL" : "ADL";
        const char *expected_class = evivor_replay_expected_prediction[i] ? "FALL" : "ADL";
        if (prediction_match) ++prediction_passed;
        if (std::abs(actual_q - expected_q) <= 1) ++output_within_1;
        if (q_match) ++exact_outputs;

        printf("%u,%s,%d,%d,%s,%s,%.6f,%d,%d\r\n",
               static_cast<unsigned>(i),
               evivor_replay_actual_label[i] ? "FALL" : "ADL",
               expected_q, actual_q, expected_class, actual_class,
               result.fall_probability, q_match ? 1 : 0,
               prediction_match ? 1 : 0);
        fflush(stdout);
    }

    const bool replay_pass =
        prediction_passed == EVIVOR_REPLAY_COUNT &&
        output_within_1 == EVIVOR_REPLAY_COUNT;
    printf("REPLAY_SUMMARY | predictions=%u/%u | outputs_within_1=%u/%u | exact_q=%u/%u | result=%s\r\n",
           prediction_passed, EVIVOR_REPLAY_COUNT,
           output_within_1, EVIVOR_REPLAY_COUNT,
           exact_outputs, EVIVOR_REPLAY_COUNT,
           replay_pass ? "PASS" : "CHECK_REQUIRED");
    printf("NOTE: This verifies model/runtime parity on recorded windows; it does not validate real lower-back sensor performance.\r\n");
    fflush(stdout);

    while (true) {
        sleep_ms(5000);
        printf("REPLAY_TEST_IDLE | model remains initialized\r\n");
        fflush(stdout);
    }
}
