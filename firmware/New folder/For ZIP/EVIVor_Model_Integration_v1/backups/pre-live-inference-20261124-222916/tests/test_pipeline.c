#include <assert.h>
#include <math.h>
#include <setjmp.h>
#include <stdarg.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

static int test_printf(const char *format, ...);
#define printf test_printf
#define main firmware_main
#include "../src/main_hardware.c"
#undef main
#undef printf
#include "../src/mpu6050.c"
#include "../src/imu_window.c"

i2c_inst_t test_i2c;
static uint8_t registers[128];
static uint8_t selected_register;
static uint64_t fake_time;
static uint32_t bus_calls;
static uint32_t fail_at;
static bool short_transfer;
static int corrupt_register;
static int model_init_calls;
static int inference_calls;
static evivor_inference_status_t fake_model_status;
static void (*core_entry)(void);
static bool running_main;
static int status_sleeps;
static jmp_buf main_exit;
static char log_output[8192];
static size_t log_length;

static int test_printf(const char *format, ...) {
    va_list args;
    va_start(args, format);
    int written = vsnprintf(log_output + log_length, sizeof(log_output) - log_length, format, args);
    va_end(args);
    assert(written >= 0 && (size_t)written < sizeof(log_output) - log_length);
    log_length += (size_t)written;
    return written;
}

static void reset_fixture(void) {
    memset(registers, 0, sizeof(registers));
    registers[MPU6050_REG_WHO_AM_I] = 0x68u;
    selected_register = 0;
    fake_time = 0;
    bus_calls = fail_at = 0;
    short_transfer = false;
    corrupt_register = -1;
    memset(&sensor_status, 0, sizeof(sensor_status));
    memset(&published_status, 0, sizeof(published_status));
    critical_section_init(&status_lock);
    next_sample_us = retry_us = 0;
    model_init_calls = inference_calls = 0;
    fake_model_status = EVIVOR_INFERENCE_OK;
    core_entry = NULL;
    running_main = false;
    status_sleeps = 0;
    log_length = 0;
    log_output[0] = '\0';
}

uint i2c_init(i2c_inst_t *i2c, uint baudrate) {
    assert(i2c == i2c0 && baudrate == EVIVOR_I2C_BAUDRATE);
    return baudrate;
}

static bool transfer_failed(i2c_inst_t *i2c, uint8_t address, uint timeout_us) {
    assert(i2c == i2c0 && address == EVIVOR_MPU6050_ADDRESS);
    assert(timeout_us == EVIVOR_I2C_TIMEOUT_US && timeout_us < EVIVOR_IMU_PERIOD_US);
    bus_calls++;
    fake_time += 100u;
    return bus_calls == fail_at;
}

int i2c_write_timeout_us(i2c_inst_t *i2c, uint8_t address, const uint8_t *data,
                         size_t length, bool nostop, uint timeout_us) {
    if (transfer_failed(i2c, address, timeout_us)) return short_transfer ? (int)length - 1 : -2;
    assert(length == 1u || length == 2u);
    if (length == 1u) {
        assert(nostop);
        selected_register = data[0];
    } else {
        assert(!nostop);
        registers[data[0]] = data[1];
    }
    return (int)length;
}

int i2c_read_timeout_us(i2c_inst_t *i2c, uint8_t address, uint8_t *data,
                        size_t length, bool nostop, uint timeout_us) {
    if (transfer_failed(i2c, address, timeout_us)) return short_transfer ? (int)length - 1 : -2;
    assert(!nostop && (size_t)selected_register + length <= sizeof(registers));
    memcpy(data, registers + selected_register, length);
    if (corrupt_register >= selected_register &&
        (size_t)corrupt_register < (size_t)selected_register + length) {
        data[corrupt_register - selected_register] ^= 0x08u;
    }
    if (selected_register == MPU6050_REG_INT_STATUS) registers[selected_register] = 0;
    return (int)length;
}

void stdio_init_all(void) {}
void sleep_ms(uint32_t milliseconds) {
    if (running_main && milliseconds == 2000u && ++status_sleeps == 2) longjmp(main_exit, 1);
    fake_time += (uint64_t)milliseconds * 1000u;
}
uint64_t time_us_64(void) { return fake_time; }
void tight_loop_contents(void) {}
void gpio_set_function(unsigned int pin, unsigned int function) {
    assert((pin == 4u || pin == 5u) && function == GPIO_FUNC_I2C);
}
void gpio_pull_up(unsigned int pin) { assert(pin == 4u || pin == 5u); }
void critical_section_init(critical_section_t *section) { section->held = 0; }
void critical_section_enter_blocking(critical_section_t *section) {
    assert(!section->held);
    section->held = 1;
}
void critical_section_exit(critical_section_t *section) {
    assert(section->held);
    section->held = 0;
}
void multicore_launch_core1(void (*entry)(void)) { core_entry = entry; }
evivor_inference_status_t evivor_inference_init(void) {
    model_init_calls++;
    return fake_model_status;
}
size_t evivor_inference_arena_used_bytes(void) { return 8676u; }
const char *evivor_inference_last_error(void) { return "mock_model"; }
evivor_inference_status_t evivor_inference_run_normalized(
    const float *values, size_t count, evivor_inference_result_t *result) {
    (void)values;
    (void)count;
    (void)result;
    inference_calls++;
    return EVIVOR_INFERENCE_RUNTIME_ERROR;
}
evivor_inference_status_t evivor_inference_run_raw(
    const float *values, size_t count, evivor_inference_result_t *result) {
    return evivor_inference_run_normalized(values, count, result);
}

static void close_float(float actual, float expected) {
    assert(fabsf(actual - expected) <= 0.0001f * fmaxf(1.0f, fabsf(expected)));
}

static void put_i16(size_t index, int16_t value) {
    uint16_t bits = (uint16_t)value;
    registers[index] = (uint8_t)(bits >> 8);
    registers[index + 1u] = (uint8_t)bits;
}

static void prepare_sample(void) {
    registers[MPU6050_REG_INT_STATUS] = 1u;
    put_i16(0x3Bu, 2048);
    put_i16(0x3Du, -4096);
    put_i16(0x3Fu, 1024);
    put_i16(0x41u, 30000);
    put_i16(0x43u, 164);
    put_i16(0x45u, -328);
    put_i16(0x47u, 492);
}

static void test_sensor_initialization(void) {
    reset_fixture();
    assert(mpu6050_init(i2c0, EVIVOR_MPU6050_ADDRESS));
    assert(registers[0x19u] == 4u && registers[0x1Au] == 3u);
    assert(registers[0x1Bu] == 0x18u && registers[0x1Cu] == 0x18u);
    assert(EVIVOR_IMU_PERIOD_US == 5000u && EVIVOR_MODEL_SAMPLE_HZ == 50u);
    const uint32_t initialization_calls = bus_calls;
    for (uint32_t fail = 1; fail <= initialization_calls; ++fail) {
        for (int short_read = 0; short_read < 2; ++short_read) {
            reset_fixture();
            fail_at = fail;
            short_transfer = short_read != 0;
            assert(!mpu6050_init(i2c0, EVIVOR_MPU6050_ADDRESS));
        }
    }
    for (int reg = 0x19; reg <= 0x1C; ++reg) {
        reset_fixture();
        corrupt_register = reg;
        assert(!mpu6050_init(i2c0, EVIVOR_MPU6050_ADDRESS));
    }
    reset_fixture();
    corrupt_register = 0x6B;
    assert(!mpu6050_init(i2c0, EVIVOR_MPU6050_ADDRESS));
    reset_fixture();
    registers[0x75u] = 0;
    assert(!mpu6050_init(i2c0, EVIVOR_MPU6050_ADDRESS));
    puts("PASS: 200 Hz configuration, register readback, all initialization transfer failures");
}

static void test_sensor_reads(void) {
    reset_fixture();
    prepare_sample();
    mpu6050_sample_t sample = {0};
    assert(mpu6050_poll_sample(i2c0, EVIVOR_MPU6050_ADDRESS, &sample) == MPU6050_SAMPLE_READY);
    close_float(sample.ax_g, 1.0f);
    close_float(sample.ay_g, -2.0f);
    close_float(sample.az_g, 0.5f);
    close_float(sample.gx_dps, 10.0f);
    close_float(sample.gy_dps, -20.0f);
    close_float(sample.gz_dps, 30.0f);
    mpu6050_sample_t previous = sample;
    assert(mpu6050_poll_sample(i2c0, EVIVOR_MPU6050_ADDRESS, &sample) == MPU6050_NO_DATA);
    assert(memcmp(&sample, &previous, sizeof(sample)) == 0);
    for (uint32_t fail = 1; fail <= 4; ++fail) {
        for (int short_read = 0; short_read < 2; ++short_read) {
            reset_fixture();
            prepare_sample();
            sample = previous;
            fail_at = fail;
            short_transfer = short_read != 0;
            assert(mpu6050_poll_sample(i2c0, EVIVOR_MPU6050_ADDRESS, &sample) == MPU6050_READ_ERROR);
            assert(memcmp(&sample, &previous, sizeof(sample)) == 0);
        }
    }
    reset_fixture();
    put_i16(0x3Bu, INT16_MIN);
    put_i16(0x3Du, INT16_MAX);
    put_i16(0x43u, INT16_MIN);
    assert(mpu6050_read_sample(i2c0, EVIVOR_MPU6050_ADDRESS, &sample));
    close_float(sample.ax_g, -16.0f);
    close_float(sample.ay_g, 32767.0f / 2048.0f);
    close_float(sample.gx_dps, -32768.0f / 16.4f);
    assert(mpu6050_poll_sample(i2c0, EVIVOR_MPU6050_ADDRESS, NULL) == MPU6050_READ_ERROR);
    assert(!mpu6050_read_sample(i2c0, EVIVOR_MPU6050_ADDRESS, NULL));
    puts("PASS: signed g/dps conversion, six-channel order, freshness, bounded error propagation");
}

static void tick_at(uint64_t time) {
    fake_time = time;
    sample_tick(time);
}

static void test_sampling_and_recovery(void) {
    reset_fixture();
    sample_tick(fake_time);
    assert(sensor_status.online && published_status.online);
    const uint64_t first_due = next_sample_us;
    const uint32_t calls_before = bus_calls;
    prepare_sample();
    tick_at(first_due - 1u);
    assert(bus_calls == calls_before && sensor_status.samples == 0);
    tick_at(first_due);
    assert(sensor_status.samples == 1 && published_status.sample_valid);
    assert(next_sample_us == first_due + EVIVOR_IMU_PERIOD_US);
    tick_at(next_sample_us);
    assert(sensor_status.not_ready == 1 && sensor_status.samples == 1);
    prepare_sample();
    uint64_t due = next_sample_us;
    tick_at(due + 3u * EVIVOR_IMU_PERIOD_US + 123u);
    assert(sensor_status.missed_periods == 3 && sensor_status.samples == 2);
    assert(next_sample_us == due + 4u * EVIVOR_IMU_PERIOD_US);
    const uint32_t calls_after = bus_calls;
    sample_tick(fake_time);
    assert(bus_calls == calls_after && sensor_status.samples == 2);
    fail_at = bus_calls + 1u;
    tick_at(next_sample_us);
    assert(!sensor_status.online && !published_status.sample_valid && sensor_status.read_errors == 1);
    const uint64_t retry = retry_us;
    const uint32_t failed_calls = bus_calls;
    tick_at(retry - 1u);
    assert(bus_calls == failed_calls);
    tick_at(retry);
    assert(sensor_status.online && !sensor_status.sample_valid);
    assert(next_sample_us == fake_time + EVIVOR_IMU_PERIOD_US);
    prepare_sample();
    tick_at(next_sample_us);
    assert(sensor_status.samples == 3 && published_status.sample_valid && inference_calls == 0);
    reset_fixture();
    registers[0x75u] = 0;
    sample_tick(fake_time);
    assert(!sensor_status.online && sensor_status.init_errors == 1);
    tick_at(retry_us - 1u);
    assert(sensor_status.init_errors == 1);
    tick_at(retry_us);
    assert(sensor_status.init_errors == 2);
    puts("PASS: deadline boundaries, no catch-up bursts, missing data, disconnect/retry/reconnect");
}

static void test_windows(void) {
    imu_window_t window;
    float output[EVIVOR_WINDOW_SAMPLES * EVIVOR_WINDOW_CHANNELS + 1u];
    float channels[EVIVOR_WINDOW_CHANNELS];
    imu_window_init(&window);
    assert(!imu_window_copy_normalized(&window, output, 600u));
    imu_window_init(NULL);
    imu_window_push(NULL, channels);
    imu_window_push(&window, NULL);
    assert(window.count == 0);
    assert(!imu_window_copy_normalized(NULL, output, 600u));
    uint32_t emitted = 0;
    for (uint32_t index = 0; index < 400u; ++index) {
        for (size_t ch = 0; ch < EVIVOR_WINDOW_CHANNELS; ++ch) channels[ch] = (float)index + (float)ch / 8.0f;
        imu_window_push(&window, channels);
        if (index < 99u) assert(!imu_window_copy_normalized(&window, output, 600u));
        if (window.count == EVIVOR_WINDOW_SAMPLES && window.samples_since_emit >= EVIVOR_WINDOW_STRIDE) {
            assert(index == 99u + emitted * 25u);
            output[600] = 12345.0f;
            assert(imu_window_copy_normalized(&window, output, 601u));
            assert(output[600] == 12345.0f);
            for (size_t row = 0; row < EVIVOR_WINDOW_SAMPLES; ++row) {
                for (size_t ch = 0; ch < EVIVOR_WINDOW_CHANNELS; ++ch) {
                    float raw = (float)(index - 99u + (uint32_t)row) + (float)ch / 8.0f;
                    close_float(output[row * 6u + ch], (raw - EVIVOR_CNN_MEAN[ch]) / EVIVOR_CNN_STD[ch]);
                }
            }
            emitted++;
            window.samples_since_emit = 0;
        }
    }
    assert(emitted == 13u && window.count == 100u);
    assert(!imu_window_copy_normalized(&window, NULL, 600u));
    assert(!imu_window_copy_normalized(&window, output, 599u));
    imu_window_init(&window);
    assert(window.count == 0 && window.samples_since_emit == 0 && window.next_write == 0);
    for (size_t ch = 0; ch < 6u; ++ch) channels[ch] = EVIVOR_CNN_MEAN[ch] + EVIVOR_CNN_STD[ch] * ((float)ch - 2.0f);
    for (size_t row = 0; row < 100u; ++row) imu_window_push(&window, channels);
    assert(imu_window_copy_normalized(&window, output, 600u));
    for (size_t row = 0; row < 100u; ++row) {
        for (size_t ch = 0; ch < 6u; ++ch) close_float(output[row * 6u + ch], (float)ch - 2.0f);
    }
    puts("PASS: first 100-sample window, 25-sample stride, wraparound, reset, channel-wise normalization");
}

static void test_classification_blocked(void) {
    for (int model_ok = 0; model_ok < 2; ++model_ok) {
        reset_fixture();
        fake_model_status = model_ok ? EVIVOR_INFERENCE_OK : EVIVOR_INFERENCE_RUNTIME_ERROR;
        running_main = true;
        if (setjmp(main_exit) == 0) firmware_main();
        running_main = false;
        assert(model_init_calls == 1 && inference_calls == 0 && core_entry == acquire_imu);
        assert(strstr(log_output, "LIVE_INFERENCE_BLOCKED") != NULL);
        assert(strstr(log_output, "classification=BLOCKED") != NULL);
        assert(strstr(log_output, "MAX30102") == NULL && strstr(log_output, "DS18B20") == NULL);
    }
    puts("PASS: startup blocks unverified live classification regardless of model initialization");
}

int main(void) {
    test_sensor_initialization();
    test_sensor_reads();
    test_sampling_and_recovery();
    test_windows();
    test_classification_blocked();
    puts("HOST_TEST_SUMMARY | suites=5/5 | actual production C with mocked Pico/I2C APIs");
    puts("NOT VERIFIED: real hardware timing, Butterworth/decimation, axis equivalence, live or replay inference");
    return 0;
}
