#include <assert.h>
#include <math.h>
#include <stdarg.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

static int test_printf(const char *format, ...);
#define printf test_printf
#define main firmware_main
#include "../src/main_hardware.c"
#undef main
/* Kept inside the printf->test_printf mapping so the Wi-Fi status lines are
 * captured in log_output like the rest of the firmware diagnostics. */
#include "../src/evivor_wifi.c"
#include "../src/evivor_vitals.c"
#include "../src/evivor_health.c"
#include "../src/ds18b20_protocol.c"
#include "../src/evivor_http.c"
#include "../src/evivor_upload.c"
#undef printf
#include "../src/mpu6050.c"
#include "../src/imu_window.c"
#include "../src/evivor_preprocess.c"

i2c_inst_t test_i2c1;
i2c_inst_t test_i2c0;
cyw43_t cyw43_state;

static uint8_t registers[128];
static uint8_t selected_register;
static uint64_t fake_time;
static uint32_t bus_calls;
static uint32_t fail_at;
static bool short_transfer;
static int corrupt_register;
static int model_init_calls;
static int inference_calls;
static int raw_inference_calls;
static evivor_inference_status_t fake_model_status;
static float last_model_input[EVIVOR_WINDOW_SAMPLES * EVIVOR_WINDOW_CHANNELS];
static void (*core_entry)(void);
static char log_output[32768];
static size_t log_length;

/* CYW43/lwIP radio mocks driven by the host tests. */
static int fake_wifi_init_result;
static int fake_wifi_link;
static int connect_async_calls;
static int connect_async_result;
static int enable_sta_calls;
static char last_wifi_ssid[64];
static uint32_t last_wifi_auth;
static bool fake_inference_is_fall;
static int lwip_begin_calls;
static int lwip_end_calls;
static int lwip_lock_depth;

/* Fake raw-TCP layer for the HTTP/uploader host tests. */
#define FAKE_REQUEST_CAP 1024
struct tcp_pcb {
    void *arg;
    tcp_recv_fn recv;
    tcp_err_fn errf;
    tcp_connected_fn connected;
    uint16_t port;
    uint32_t ip;
    bool in_use;
};
static struct tcp_pcb fake_pcb;
static bool fake_pcb_allocated;
static bool fake_tcp_new_fails;
static err_t fake_tcp_connect_result;
static err_t fake_tcp_write_result;
static err_t fake_tcp_output_result;
static err_t fake_tcp_close_result;
static int fake_tcp_new_calls;
static int fake_tcp_connect_calls;
static int fake_tcp_write_calls;
static int fake_tcp_output_calls;
static int fake_tcp_close_calls;
static int fake_tcp_abort_calls;
static int fake_pbuf_free_calls;
static uint32_t fake_tcp_recved_total;
static uint32_t fake_tcp_last_ip;
static uint16_t fake_tcp_last_port;
static uint8_t fake_tcp_last_flags;
static char fake_request[FAKE_REQUEST_CAP];
static size_t fake_request_len;

static void reset_fake_tcp(void) {
    memset(&fake_pcb, 0, sizeof(fake_pcb));
    fake_pcb_allocated = false;
    fake_tcp_new_fails = false;
    fake_tcp_connect_result = ERR_OK;
    fake_tcp_write_result = ERR_OK;
    fake_tcp_output_result = ERR_OK;
    fake_tcp_close_result = ERR_OK;
    fake_tcp_new_calls = 0;
    fake_tcp_connect_calls = 0;
    fake_tcp_write_calls = 0;
    fake_tcp_output_calls = 0;
    fake_tcp_close_calls = 0;
    fake_tcp_abort_calls = 0;
    fake_pbuf_free_calls = 0;
    fake_tcp_recved_total = 0u;
    fake_tcp_last_ip = 0u;
    fake_tcp_last_port = 0u;
    fake_tcp_last_flags = 0u;
    fake_request_len = 0u;
    fake_request[0] = '\0';
}

/* MAX30102 / DS18B20 host stand-ins for the main_hardware.c adapters. */
static int fake_max_init_calls;
static int fake_max_read_calls;
static int fake_temp_init_calls;
static int fake_temp_start_calls;
static int fake_temp_read_calls;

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
    critical_section_init(&shared_lock);
    next_poll_us = retry_us = last_capture_us = 0;
    memset(&active_window, 0, sizeof(active_window));
    memset(&preprocess, 0, sizeof(preprocess));
    memset(pending_window, 0, sizeof(pending_window));
    pending_sequence = consumed_sequence = 0;
    model_init_calls = inference_calls = raw_inference_calls = 0;
    fake_model_status = EVIVOR_INFERENCE_OK;
    memset(last_model_input, 0, sizeof(last_model_input));
    core_entry = NULL;
    log_length = 0;
    log_output[0] = '\0';
    fake_wifi_init_result = 0;
    fake_wifi_link = CYW43_LINK_DOWN;
    connect_async_calls = 0;
    connect_async_result = 0;
    enable_sta_calls = 0;
    last_wifi_ssid[0] = '\0';
    last_wifi_auth = 0u;
    memset(&cyw43_state, 0, sizeof(cyw43_state));
    evivor_wifi_set_credentials("", "");
    fake_inference_is_fall = false;
    lwip_begin_calls = lwip_end_calls = lwip_lock_depth = 0;
    reset_fake_tcp();
    fake_max_init_calls = fake_max_read_calls = 0;
    fake_temp_init_calls = fake_temp_start_calls = fake_temp_read_calls = 0;
    memset(&uploader, 0, sizeof(uploader));
    memset(&health_monitor, 0, sizeof(health_monitor));
    memset(&health_snapshot, 0, sizeof(health_snapshot));
}

uint i2c_init(i2c_inst_t *i2c, uint baudrate) {
    assert(i2c == EVIVOR_I2C_PORT && baudrate == EVIVOR_I2C_BAUDRATE);
    return baudrate;
}

static bool transfer_failed(i2c_inst_t *i2c, uint8_t address, uint timeout_us) {
    assert(i2c == EVIVOR_I2C_PORT && address == EVIVOR_MPU6050_ADDRESS);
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
void sleep_ms(uint32_t milliseconds) { fake_time += (uint64_t)milliseconds * 1000u; }
uint64_t time_us_64(void) { return fake_time; }
absolute_time_t get_absolute_time(void) {
    absolute_time_t now = {fake_time};
    return now;
}
absolute_time_t delayed_by_ms(absolute_time_t time, uint32_t delay_ms) {
    time.value += (uint64_t)delay_ms * 1000u;
    return time;
}
int64_t absolute_time_diff_us(absolute_time_t from, absolute_time_t to) {
    return (int64_t)(to.value - from.value);
}
uint32_t to_ms_since_boot(absolute_time_t t) { return (uint32_t)(t.value / 1000u); }
void tight_loop_contents(void) {}
void gpio_set_function(unsigned int pin, unsigned int function) {
    assert((pin == EVIVOR_I2C_SDA_PIN || pin == EVIVOR_I2C_SCL_PIN) &&
           function == GPIO_FUNC_I2C);
}
void gpio_pull_up(unsigned int pin) {
    assert(pin == EVIVOR_I2C_SDA_PIN || pin == EVIVOR_I2C_SCL_PIN);
}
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

int cyw43_arch_init(void) { return fake_wifi_init_result; }
void cyw43_arch_enable_sta_mode(void) { enable_sta_calls++; }
int cyw43_arch_wifi_connect_async(const char *ssid, const char *pw, uint32_t auth) {
    (void)pw;
    connect_async_calls++;
    last_wifi_auth = auth;
    if (ssid != NULL) {
        size_t length = strlen(ssid);
        if (length >= sizeof(last_wifi_ssid)) length = sizeof(last_wifi_ssid) - 1u;
        memcpy(last_wifi_ssid, ssid, length);
        last_wifi_ssid[length] = '\0';
    } else {
        last_wifi_ssid[0] = '\0';
    }
    return connect_async_result;
}
int cyw43_tcpip_link_status(cyw43_t *self, int itf) {
    (void)self;
    (void)itf;
    return fake_wifi_link;
}
const ip4_addr_t *netif_ip4_addr(const struct netif *netif) { return &netif->ip_addr; }
char *ip4addr_ntoa(const ip4_addr_t *addr) {
    static char text[16];
    if (addr == NULL) {
        memcpy(text, "0.0.0.0", 8u);
        return text;
    }
    snprintf(text, sizeof(text), "%u.%u.%u.%u",
             (unsigned)((addr->addr >> 24) & 0xFFu), (unsigned)((addr->addr >> 16) & 0xFFu),
             (unsigned)((addr->addr >> 8) & 0xFFu), (unsigned)(addr->addr & 0xFFu));
    return text;
}

void cyw43_arch_lwip_begin(void) {
    lwip_begin_calls++;
    lwip_lock_depth++;
}
void cyw43_arch_lwip_end(void) {
    lwip_end_calls++;
    assert(lwip_lock_depth > 0);
    lwip_lock_depth--;
}
uint32_t get_rand_32(void) { return 0x13572468u; }

int ip4addr_aton(const char *cp, ip4_addr_t *addr) {
    if (cp == NULL || addr == NULL) return 0;
    uint32_t value = 0u;
    uint32_t part = 0u;
    int parts = 0;
    for (const char *p = cp; ; ++p) {
        if (*p >= '0' && *p <= '9') {
            part = part * 10u + (uint32_t)(*p - '0');
            if (part > 255u) return 0;
        } else if (*p == '.' || *p == '\0') {
            if (parts >= 4) return 0;
            value = (value << 8) | part;
            parts++;
            part = 0u;
            if (*p == '\0') break;
        } else {
            return 0;
        }
    }
    if (parts != 4) return 0;
    addr->addr = value;
    return 1;
}

/* Fake raw-TCP functions backing evivor_http.c. */
struct tcp_pcb *tcp_new(void) {
    fake_tcp_new_calls++;
    if (fake_tcp_new_fails || fake_pcb_allocated) return NULL;
    memset(&fake_pcb, 0, sizeof(fake_pcb));
    fake_pcb.in_use = true;
    fake_pcb_allocated = true;
    return &fake_pcb;
}
void tcp_arg(struct tcp_pcb *pcb, void *arg) {
    assert(pcb == &fake_pcb);
    pcb->arg = arg;
}
void tcp_recv(struct tcp_pcb *pcb, tcp_recv_fn recv) {
    assert(pcb == &fake_pcb);
    pcb->recv = recv;
}
void tcp_err(struct tcp_pcb *pcb, tcp_err_fn errf) {
    assert(pcb == &fake_pcb);
    pcb->errf = errf;
}
err_t tcp_connect(struct tcp_pcb *pcb, const ip_addr_t *ipaddr, u16_t port,
                  tcp_connected_fn connected) {
    assert(pcb == &fake_pcb && ipaddr != NULL);
    fake_tcp_connect_calls++;
    fake_tcp_last_ip = ipaddr->addr;
    fake_tcp_last_port = port;
    pcb->ip = ipaddr->addr;
    pcb->port = port;
    pcb->connected = connected;
    return fake_tcp_connect_result;
}
err_t tcp_write(struct tcp_pcb *pcb, const void *dataptr, u16_t len,
                u8_t apiflags) {
    assert(pcb == &fake_pcb && dataptr != NULL);
    fake_tcp_write_calls++;
    fake_tcp_last_flags = apiflags;
    if (fake_tcp_write_result != ERR_OK) return fake_tcp_write_result;
    assert(fake_request_len + (size_t)len < sizeof(fake_request));
    memcpy(fake_request + fake_request_len, dataptr, (size_t)len);
    fake_request_len += (size_t)len;
    fake_request[fake_request_len] = '\0';
    return ERR_OK;
}
err_t tcp_output(struct tcp_pcb *pcb) {
    assert(pcb == &fake_pcb);
    fake_tcp_output_calls++;
    return fake_tcp_output_result;
}
void tcp_recved(struct tcp_pcb *pcb, u16_t len) {
    assert(pcb == &fake_pcb);
    fake_tcp_recved_total += (uint32_t)len;
}
err_t tcp_close(struct tcp_pcb *pcb) {
    assert(pcb == &fake_pcb);
    fake_tcp_close_calls++;
    if (fake_tcp_close_result != ERR_OK) return fake_tcp_close_result;
    fake_pcb_allocated = false;
    pcb->in_use = false;
    return ERR_OK;
}
void tcp_abort(struct tcp_pcb *pcb) {
    assert(pcb == &fake_pcb);
    fake_tcp_abort_calls++;
    fake_pcb_allocated = false;
    pcb->in_use = false;
}
uint16_t pbuf_copy_partial(const struct pbuf *p, void *dataptr, uint16_t len,
                           uint16_t offset) {
    assert(p != NULL && dataptr != NULL && p->payload != NULL);
    if (offset >= p->tot_len) return 0u;
    uint16_t copy = (uint16_t)(p->tot_len - offset);
    if (len < copy) copy = len;
    memcpy(dataptr, (const uint8_t *)p->payload + offset, copy);
    return copy;
}
uint8_t pbuf_free(struct pbuf *p) {
    assert(p != NULL);
    fake_pbuf_free_calls++;
    return 1u;
}

static void fake_tcp_connected(err_t err) {
    assert(fake_pcb_allocated && fake_pcb.connected != NULL);
    tcp_connected_fn fn = fake_pcb.connected;
    fake_pcb.connected = NULL;
    assert(fn(fake_pcb.arg, &fake_pcb, err) == ERR_OK);
}
static void fake_tcp_receive(const char *data, size_t len, bool close_after) {
    assert(fake_pcb_allocated && fake_pcb.recv != NULL);
    struct pbuf p;
    p.tot_len = (uint16_t)len;
    p.len = (uint16_t)len;
    p.payload = data;
    if (len > 0u) {
        assert(fake_pcb.recv(fake_pcb.arg, &fake_pcb, &p, ERR_OK) == ERR_OK);
    }
    if (close_after) {
        assert(fake_pcb.recv(fake_pcb.arg, &fake_pcb, NULL, ERR_OK) == ERR_OK);
    }
}
static void fake_tcp_error(err_t err) {
    assert(fake_pcb_allocated && fake_pcb.errf != NULL);
    tcp_err_fn fn = fake_pcb.errf;
    void *arg = fake_pcb.arg;
    fake_pcb_allocated = false;
    fake_pcb.errf = NULL;
    fake_pcb.recv = NULL;
    fake_pcb.connected = NULL;
    fn(arg, err);
}

/* MAX30102 / DS18B20 stand-ins for the main_hardware.c adapters; the
 * production drivers are compiled by the Pico build, while the host suite
 * focuses on vitals, scheduling, HTTP and upload logic. */
bool max30102_init(i2c_inst_t *i2c, uint8_t address) {
    assert(i2c == EVIVOR_I2C_PORT && address == EVIVOR_MAX30102_ADDRESS);
    fake_max_init_calls++;
    return false;
}
int max30102_read_fifo(i2c_inst_t *i2c, uint8_t address,
                       max30102_sample_t *samples, size_t capacity) {
    assert(i2c == EVIVOR_I2C_PORT && address == EVIVOR_MAX30102_ADDRESS);
    assert(samples != NULL && capacity > 0u);
    fake_max_read_calls++;
    return 0;
}
ds18b20_result_t ds18b20_init(uint pin) {
    assert(pin == EVIVOR_DS18B20_PIN);
    fake_temp_init_calls++;
    return DS18B20_OK;
}
ds18b20_result_t ds18b20_start_conversion(uint pin) {
    assert(pin == EVIVOR_DS18B20_PIN);
    fake_temp_start_calls++;
    return DS18B20_NO_DEVICE;
}
ds18b20_result_t ds18b20_read_temperature_c(uint pin, float *temperature_c) {
    assert(pin == EVIVOR_DS18B20_PIN && temperature_c != NULL);
    fake_temp_read_calls++;
    return DS18B20_NO_DEVICE;
}

evivor_inference_status_t evivor_inference_init(void) {
    model_init_calls++;
    return fake_model_status;
}
size_t evivor_inference_arena_used_bytes(void) { return 8676u; }
const char *evivor_inference_last_error(void) { return "mock_model"; }
evivor_inference_status_t evivor_inference_run_normalized(
    const float *values, size_t count, evivor_inference_result_t *result) {
    assert(values != NULL && result != NULL);
    assert(count == EVIVOR_WINDOW_SAMPLES * EVIVOR_WINDOW_CHANNELS);
    if (fake_model_status != EVIVOR_INFERENCE_OK) return fake_model_status;
    memcpy(last_model_input, values, sizeof(last_model_input));
    inference_calls++;
    result->output_int8 = -128;
    result->fall_probability = fake_inference_is_fall ? 0.9f : 0.0f;
    result->is_fall = fake_inference_is_fall;
    return EVIVOR_INFERENCE_OK;
}
evivor_inference_status_t evivor_inference_run_raw(
    const float *values, size_t count, evivor_inference_result_t *result) {
    raw_inference_calls++;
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
    assert(mpu6050_init(EVIVOR_I2C_PORT, EVIVOR_MPU6050_ADDRESS));
    assert(registers[0x19u] == 4u && registers[0x1Au] == 3u);
    assert(registers[0x1Bu] == 0x18u && registers[0x1Cu] == 0x18u);
    assert(EVIVOR_IMU_PERIOD_US == 5000u && EVIVOR_IMU_POLL_US == 1000u);
    assert(EVIVOR_DECIMATION_FACTOR == 4u);
    const uint32_t initialization_calls = bus_calls;
    for (uint32_t fail = 1; fail <= initialization_calls; ++fail) {
        for (int short_read = 0; short_read < 2; ++short_read) {
            reset_fixture();
            fail_at = fail;
            short_transfer = short_read != 0;
            assert(!mpu6050_init(EVIVOR_I2C_PORT, EVIVOR_MPU6050_ADDRESS));
        }
    }
    for (int reg = 0x19; reg <= 0x1C; ++reg) {
        reset_fixture();
        corrupt_register = reg;
        assert(!mpu6050_init(EVIVOR_I2C_PORT, EVIVOR_MPU6050_ADDRESS));
    }
    reset_fixture();
    corrupt_register = 0x6B;
    assert(!mpu6050_init(EVIVOR_I2C_PORT, EVIVOR_MPU6050_ADDRESS));
    reset_fixture();
    registers[0x75u] = 0;
    assert(!mpu6050_init(EVIVOR_I2C_PORT, EVIVOR_MPU6050_ADDRESS));
    puts("PASS: 200 Hz configuration, register readback, all initialization transfer failures");
}

static void test_sensor_reads(void) {
    reset_fixture();
    prepare_sample();
    mpu6050_sample_t sample = {0};
    assert(mpu6050_poll_sample(EVIVOR_I2C_PORT, EVIVOR_MPU6050_ADDRESS, &sample) == MPU6050_SAMPLE_READY);
    close_float(sample.ax_g, 1.0f);
    close_float(sample.ay_g, -2.0f);
    close_float(sample.az_g, 0.5f);
    close_float(sample.gx_dps, 10.0f);
    close_float(sample.gy_dps, -20.0f);
    close_float(sample.gz_dps, 30.0f);
    mpu6050_sample_t previous = sample;
    assert(mpu6050_poll_sample(EVIVOR_I2C_PORT, EVIVOR_MPU6050_ADDRESS, &sample) == MPU6050_NO_DATA);
    assert(memcmp(&sample, &previous, sizeof(sample)) == 0);
    for (uint32_t fail = 1; fail <= 4; ++fail) {
        for (int short_read = 0; short_read < 2; ++short_read) {
            reset_fixture();
            prepare_sample();
            sample = previous;
            fail_at = fail;
            short_transfer = short_read != 0;
            assert(mpu6050_poll_sample(EVIVOR_I2C_PORT, EVIVOR_MPU6050_ADDRESS, &sample) == MPU6050_READ_ERROR);
            assert(memcmp(&sample, &previous, sizeof(sample)) == 0);
        }
    }
    reset_fixture();
    put_i16(0x3Bu, INT16_MIN);
    put_i16(0x3Du, INT16_MAX);
    put_i16(0x43u, INT16_MIN);
    assert(mpu6050_read_sample(EVIVOR_I2C_PORT, EVIVOR_MPU6050_ADDRESS, &sample));
    close_float(sample.ax_g, -16.0f);
    close_float(sample.ay_g, 32767.0f / 2048.0f);
    close_float(sample.gx_dps, -32768.0f / 16.4f);
    assert(mpu6050_poll_sample(EVIVOR_I2C_PORT, EVIVOR_MPU6050_ADDRESS, NULL) == MPU6050_READ_ERROR);
    assert(!mpu6050_read_sample(EVIVOR_I2C_PORT, EVIVOR_MPU6050_ADDRESS, NULL));
    puts("PASS: signed g/dps conversion, six-channel order, freshness, bounded error propagation");
}

static void tick_at(uint64_t time) {
    fake_time = time;
    sample_tick(time);
}

static void test_acquisition(void) {
    reset_fixture();
    sample_tick(fake_time);
    assert(sensor_status.online && published_status.online);
    const uint64_t t0 = next_poll_us;
    assert(t0 == fake_time + EVIVOR_IMU_POLL_US);
    const uint32_t poll_calls = bus_calls;

    prepare_sample();
    tick_at(t0 - 1u);
    assert(bus_calls == poll_calls);
    tick_at(t0);
    assert(sensor_status.samples == 1 && sensor_status.decimated == 1);
    assert(next_poll_us == t0 + EVIVOR_IMU_POLL_US);

    tick_at(t0 + EVIVOR_IMU_POLL_US);
    assert(sensor_status.samples == 1 && sensor_status.gaps == 0);

    for (uint32_t n = 2; n <= 9; ++n) {
        prepare_sample();
        tick_at(t0 + n * EVIVOR_IMU_POLL_US);
    }
    assert(sensor_status.samples == 9);
    assert(sensor_status.decimated == 3 && sensor_status.gaps == 0);
    assert(active_window.count == 3);

    prepare_sample();
    tick_at(t0 + 19u * EVIVOR_IMU_POLL_US);
    assert(sensor_status.samples == 10 && sensor_status.gaps == 1);
    assert(active_window.count == 1); /* gap sample restarts the window */
    assert(next_poll_us == t0 + 20u * EVIVOR_IMU_POLL_US);

    const uint32_t calls_before_boundary = bus_calls;
    tick_at(t0 + 20u * EVIVOR_IMU_POLL_US - 1u);
    assert(bus_calls == calls_before_boundary);

    fail_at = bus_calls + 1u;
    tick_at(t0 + 20u * EVIVOR_IMU_POLL_US);
    assert(!sensor_status.online && sensor_status.read_errors == 1);
    const uint32_t failed_calls = bus_calls;
    tick_at(retry_us - 1u);
    assert(bus_calls == failed_calls);
    tick_at(retry_us);
    assert(sensor_status.online && sensor_status.samples == 10 && active_window.count == 0);

    prepare_sample();
    tick_at(next_poll_us);
    assert(sensor_status.samples == 11 && sensor_status.decimated == 5 && active_window.count == 1);
    prepare_sample();
    tick_at(next_poll_us);
    assert(sensor_status.samples == 12 && sensor_status.decimated == 5 && active_window.count == 1);
    close_float(active_window.values[0][0], 1.0f);
    close_float(active_window.values[0][3], 10.0f);

    const uint32_t calls_before_late = bus_calls;
    const uint64_t late_time = next_poll_us + 30u * EVIVOR_IMU_POLL_US;
    tick_at(late_time);
    assert(next_poll_us == late_time + EVIVOR_IMU_POLL_US);
    assert(bus_calls == calls_before_late + 2u);

    reset_fixture();
    registers[0x75u] = 0;
    sample_tick(fake_time);
    assert(!sensor_status.online && sensor_status.init_errors == 1);
    tick_at(retry_us - 1u);
    assert(sensor_status.init_errors == 1);
    tick_at(retry_us);
    assert(sensor_status.init_errors == 2);
    puts("PASS: DRDY polling, gap detection, disconnect/retry/reconnect, no catch-up bursts");
}

static void test_windows(void) {
    imu_window_t ring;
    float output[EVIVOR_WINDOW_SAMPLES * EVIVOR_WINDOW_CHANNELS + 1u];
    float channels[EVIVOR_WINDOW_CHANNELS];
    imu_window_init(&ring);
    assert(!imu_window_copy_normalized(&ring, output, 600u));
    imu_window_init(NULL);
    imu_window_push(NULL, channels);
    imu_window_push(&ring, NULL);
    assert(ring.count == 0);
    assert(!imu_window_copy_normalized(NULL, output, 600u));
    uint32_t emitted = 0;
    for (uint32_t index = 0; index < 400u; ++index) {
        for (size_t ch = 0; ch < EVIVOR_WINDOW_CHANNELS; ++ch) channels[ch] = (float)index + (float)ch / 8.0f;
        imu_window_push(&ring, channels);
        if (index < 99u) assert(!imu_window_copy_normalized(&ring, output, 600u));
        if (ring.count == EVIVOR_WINDOW_SAMPLES && ring.samples_since_emit >= EVIVOR_WINDOW_STRIDE) {
            assert(index == 99u + emitted * 25u);
            output[600] = 12345.0f;
            assert(imu_window_copy_normalized(&ring, output, 601u));
            assert(output[600] == 12345.0f);
            for (size_t row = 0; row < EVIVOR_WINDOW_SAMPLES; ++row) {
                for (size_t ch = 0; ch < EVIVOR_WINDOW_CHANNELS; ++ch) {
                    float raw = (float)(index - 99u + (uint32_t)row) + (float)ch / 8.0f;
                    close_float(output[row * 6u + ch], (raw - EVIVOR_CNN_MEAN[ch]) / EVIVOR_CNN_STD[ch]);
                }
            }
            emitted++;
            ring.samples_since_emit = 0;
        }
    }
    assert(emitted == 13u && ring.count == 100u);
    assert(!imu_window_copy_normalized(&ring, NULL, 600u));
    assert(!imu_window_copy_normalized(&ring, output, 599u));
    imu_window_init(&ring);
    assert(ring.count == 0 && ring.samples_since_emit == 0 && ring.next_write == 0);
    for (size_t ch = 0; ch < 6u; ++ch) channels[ch] = EVIVOR_CNN_MEAN[ch] + EVIVOR_CNN_STD[ch] * ((float)ch - 2.0f);
    for (size_t row = 0; row < 100u; ++row) imu_window_push(&ring, channels);
    assert(imu_window_copy_normalized(&ring, output, 600u));
    for (size_t row = 0; row < 100u; ++row) {
        for (size_t ch = 0; ch < 6u; ++ch) close_float(output[row * 6u + ch], (float)ch - 2.0f);
    }
    puts("PASS: first 100-sample window, 25-sample stride, wraparound, reset, channel-wise normalization");
}

/* Reference values generated in float64 from the documented training preprocessing:
 * sosfilt_zi(SOS) * x[0], causal DF2T cascade, filtered[::4], cast to float32. */
static const float kRefInput[40][6] = {
    {0.100000001f, -0.752239883f, 0.308178216f, 6.19996166f, 6.22815657f, 7.47995996f},
    {0.121976681f, -0.679335296f, 0.476940244f, 7.18548059f, 6.49047422f, 6.65675211f},
    {0.143866628f, -0.611864209f, 0.603167593f, 7.49875736f, 5.99322224f, 3.84027481f},
    {0.165583462f, -0.551487923f, 0.678928971f, 7.10274982f, 4.83104944f, -0.185038224f},
    {0.187041461f, -0.499693215f, 0.699464023f, 6.04428244f, 3.22517085f, -4.29807329f},
    {0.208155945f, -0.457755387f, 0.663482428f, 4.4485054f, 1.48125899f, -7.35328436f},
    {0.2288436f, -0.426707059f, 0.573245049f, 2.50410199f, -0.068739593f, -8.49974632f},
    {0.249022752f, -0.407312781f, 0.434421897f, 0.440975159f, -1.12978911f, -7.41815138f},
    {0.268613786f, -0.400050133f, 0.255735636f, -1.49693429f, -1.49992323f, -4.40974092f},
    {0.287539393f, -0.405097872f, 0.048413828f, -3.08049083f, -1.10868835f, -0.312405586f},
    {0.305724829f, -0.42233175f, -0.174516723f, -4.12245703f, -0.0305544827f, 3.73268199f},
    {0.323098391f, -0.451327413f, -0.399048477f, -4.49963284f, 1.52926004f, 6.59889984f},
    {0.339591473f, -0.491370887f, -0.611073315f, -4.16742134f, 3.27385092f, 7.48796129f},
    {0.355139017f, -0.54147619f, -0.797268867f, -3.16510224f, 4.87114239f, 6.15224791f},
    {0.36967963f, -0.600409508f, -0.945935845f, -1.61118901f, 6.017097f, 2.96377754f},
    {0.383155942f, -0.666719735f, -1.04773295f, 0.310586631f, 6.49358606f, -1.18941033f},
    {0.395514786f, -0.738774061f, -1.09626377f, 2.37299657f, 6.20991278f, -5.15058613f},
    {0.406707346f, -0.814798355f, -1.08847916f, 4.33218479f, 5.22007275f, -7.81649971f},
    {0.416689456f, -0.892920613f, -1.02486813f, 5.95650005f, 3.71247792f, -8.4446516f},
    {0.425421774f, -0.971217155f, -0.909427524f, 7.05388546f, 1.97409308f, -6.86009121f},
    {0.432869792f, -1.04776013f, -0.749411047f, 7.4945879f, 0.33581233f, -3.50414371f},
    {0.439004093f, -1.12066472f, -0.55487299f, 7.22649956f, -0.890524149f, 0.688505352f},
    {0.443800539f, -1.18813586f, -0.338037014f, 6.28131866f, -1.47148824f, 4.55013704f},
    {0.447240144f, -1.24851203f, -0.112527646f, 4.77080202f, -1.29649591f, 7.0052247f},
    {0.449309349f, -1.3003068f, 0.10748551f, 2.87355089f, -0.398856163f, 7.36998796f},
    {0.449999988f, -1.34224463f, 0.308178216f, 0.813893139f, 1.05056894f, 5.54283381f},
    {0.449309349f, -1.37329292f, 0.476940244f, -1.16464031f, 2.77588749f, 2.03265429f},
    {0.447240144f, -1.3926872f, 0.603167593f, -2.82811093f, 4.44869184f, -2.18290997f},
    {0.443800539f, -1.39994991f, 0.678928971f, -3.97983217f, 5.75057077f, -5.92975664f},
    {0.439004093f, -1.39490211f, 0.699464023f, -4.48362684f, 6.43371677f, -8.16432953f},
    {0.432869792f, -1.37766826f, 0.663482428f, -4.2799263f, 6.36809587f, -8.26426506f},
    {0.425421774f, -1.34867263f, 0.573245049f, -3.39281631f, 5.5661993f, -6.20172834f},
    {0.416689456f, -1.30862916f, 0.434421897f, -1.9271872f, 4.18066359f, -2.5511694f},
    {0.406707346f, -1.25852382f, 0.255735636f, -0.0563327633f, 2.47522092f, 1.67067289f},
    {0.395514786f, -1.19959056f, 0.048413828f, 1.99854004f, 0.774494767f, 5.28794813f},
    {0.383155942f, -1.13328028f, -0.174516723f, 3.9944663f, -0.597788572f, 7.29318762f},
    {0.36967963f, -1.06122589f, -0.399048477f, 5.69545031f, -1.38042057f, 7.12789965f},
    {0.355139017f, -0.985201657f, -0.611073315f, 6.90037107f, -1.42443049f, 4.83812046f},
    {0.339591473f, -0.907079399f, -0.797268867f, 7.46676016f, -0.72144115f, 1.06158948f},
    {0.323098391f, -0.828782856f, -0.945935845f, 7.32764912f, 0.594736278f, -3.1498692f},
};

static const float kRefDecimated[10][6] = {
    {0.100000001f, -0.752239883f, 0.308178216f, 6.19996166f, 6.22815657f, 7.47995996f},
    {0.110100165f, -0.719891429f, 0.376525789f, 6.51012897f, 6.1935091f, 6.71961355f},
    {0.181302235f, -0.521206021f, 0.647914052f, 5.90598631f, 3.58333516f, -2.21553349f},
    {0.270062119f, -0.392820567f, 0.303844631f, -0.793186665f, -1.12951028f, -5.60416555f},
    {0.338786274f, -0.489927739f, -0.588033378f, -4.35481119f, 2.4100554f, 6.09213352f},
    {0.395065099f, -0.734481156f, -1.09362185f, 1.82683074f, 6.33929825f, -2.09309316f},
    {0.432807982f, -1.04253948f, -0.772069037f, 7.4377346f, 1.10593951f, -5.50740385f},
    {0.449217558f, -1.29749739f, 0.0776898339f, 3.38368034f, -0.819889426f, 6.46917295f},
    {0.443924159f, -1.39981341f, 0.671684265f, -3.71708536f, 5.14718103f, -2.9471755f},
    {0.416951537f, -1.31146538f, 0.455756605f, -2.34488678f, 4.82320356f, -4.85619593f},
};

static int filter_run(evivor_preprocess_t *filter, size_t begin, size_t end, float out[][6]) {
    int emitted = 0;
    for (size_t n = begin; n < end; ++n) {
        float decimated[EVIVOR_WINDOW_CHANNELS];
        if (evivor_preprocess_push(filter, kRefInput[n], decimated)) {
            memcpy(out[emitted++], decimated, sizeof(decimated));
        }
    }
    return emitted;
}

static void test_filter_reference(void) {
    static evivor_preprocess_t filter;
    float out[10][6];
    evivor_preprocess_reset(&filter);
    assert(filter_run(&filter, 0, 40, out) == 10);
    float worst = 0.0f;
    for (size_t n = 0; n < 10; ++n) {
        for (size_t ch = 0; ch < 6; ++ch) {
            float error = fabsf(out[n][ch] - kRefDecimated[n][ch]);
            if (error > worst) worst = error;
            assert(error <= 2e-6f * fmaxf(1.0f, fabsf(kRefDecimated[n][ch])));
        }
    }
    assert(out[0][0] == kRefInput[0][0] && out[0][3] == kRefInput[0][3]);

    static evivor_preprocess_t chunked;
    float chunked_out[10][6];
    evivor_preprocess_reset(&chunked);
    int first = filter_run(&chunked, 0, 17, chunked_out);
    int second = filter_run(&chunked, 17, 40, chunked_out + first);
    assert(first + second == 10);
    for (size_t n = 0; n < 10; ++n) {
        for (size_t ch = 0; ch < 6; ++ch) assert(chunked_out[n][ch] == out[n][ch]);
    }

    static evivor_preprocess_t steady;
    evivor_preprocess_reset(&steady);
    const float constant[6] = {0.75f, -1.25f, 0.5f, 12.0f, -6.0f, 3.5f};
    for (int n = 0; n < 50; ++n) {
        float decimated[6];
        const bool emit = evivor_preprocess_push(&steady, constant, decimated);
        assert(emit == (n % 4 == 0));
        if (emit) {
            for (size_t ch = 0; ch < 6; ++ch) close_float(decimated[ch], constant[ch]);
        }
    }
    evivor_preprocess_reset(&steady);
    float decimated[6];
    assert(evivor_preprocess_push(&steady, constant, decimated));
    assert(decimated[0] == constant[0] && decimated[3] == constant[3]);
    assert(!evivor_preprocess_push(&steady, constant, decimated));
    assert(evivor_preprocess_push(NULL, constant, decimated) == false);
    puts("PASS: Butterworth/zi/decimation matches training reference, chunked state persists, reset re-primes");
}

static void run_captures(uint64_t first, uint32_t count) {
    for (uint32_t n = 0; n < count; ++n) {
        prepare_sample();
        tick_at(first + (uint64_t)n * EVIVOR_IMU_PERIOD_US);
    }
}

static void test_integration(void) {
    reset_fixture();
    sample_tick(fake_time);
    assert(sensor_status.online);
    const uint64_t t0 = next_poll_us;
    uint32_t processed = 0;
    for (uint32_t n = 0; n < 1600u; ++n) {
        prepare_sample();
        tick_at(t0 + (uint64_t)n * EVIVOR_IMU_PERIOD_US);
        if (run_pending_inference()) processed++;
        assert(pending_sequence == processed);
    }
    assert(sensor_status.samples == 1600u && sensor_status.decimated == 400u);
    assert(sensor_status.windows_emitted == 13u && pending_sequence == 13u);
    assert(processed == 13u && inference_calls == 13u && raw_inference_calls == 0);
    assert(active_window.count == 100u);

    const float expected[6] = {1.0f, -2.0f, 0.5f, 10.0f, -20.0f, 30.0f};
    for (size_t row = 0; row < EVIVOR_WINDOW_SAMPLES; ++row) {
        for (size_t ch = 0; ch < 6; ++ch) {
            close_float(last_model_input[row * 6u + ch],
                        (expected[ch] - EVIVOR_CNN_MEAN[ch]) / EVIVOR_CNN_STD[ch]);
        }
    }
    size_t labels = 0;
    for (const char *p = log_output; (p = strstr(p, "UNVALIDATED_PREDICTION")) != NULL; ++p) labels++;
    assert(labels == 13u);
    assert(strstr(log_output, "ALERT") == NULL);

    reset_fixture();
    sample_tick(fake_time);
    fake_model_status = EVIVOR_INFERENCE_RUNTIME_ERROR;
    run_captures(next_poll_us, 400u);
    assert(pending_sequence == 1u);
    log_length = 0;
    log_output[0] = '\0';
    assert(run_pending_inference());
    assert(strstr(log_output, "ML inference error: -3") != NULL);
    assert(strstr(log_output, "UNVALIDATED_PREDICTION") == NULL);
    puts("PASS: 1600 raw/400 decimated samples -> 13 windows -> 13 inferences, no double normalization");
}

static void test_gap_resets_filter_state(void) {
    reset_fixture();
    const uint64_t start = 1000000u;
    mpu6050_sample_t sample = {0};

    for (uint32_t n = 0; n < 5u; ++n) {
        sample.ax_g = 0.30f + 0.02f * (float)n;
        sample.ay_g = -0.60f + 0.04f * (float)n;
        sample.az_g = 0.45f - 0.03f * (float)n;
        sample.gx_dps = 4.0f + 0.5f * (float)n;
        sample.gy_dps = -2.0f + 0.25f * (float)n;
        sample.gz_dps = 1.5f - 0.1f * (float)n;
        handle_sample(start + (uint64_t)n * EVIVOR_IMU_PERIOD_US, &sample);
    }
    assert(sensor_status.samples == 5u);
    assert(sensor_status.decimated == 2u);            /* input indices 0 and 4 */
    assert(sensor_status.gaps == 0u);
    assert(active_window.count == 2u);
    assert(preprocess.primed);
    assert(preprocess.decimation_phase == 1u);        /* next emission is 3 samples away */
    assert(preprocess.state[0][0][0] != 0.0);

    /* Resume with the training reference stream after a genuine sample gap. */
    const uint64_t gap_time =
        start + 4u * EVIVOR_IMU_PERIOD_US + EVIVOR_IMU_GAP_US + 500u;
    for (uint32_t n = 0; n < 5u; ++n) {
        sample.ax_g = kRefInput[n][0];
        sample.ay_g = kRefInput[n][1];
        sample.az_g = kRefInput[n][2];
        sample.gx_dps = kRefInput[n][3];
        sample.gy_dps = kRefInput[n][4];
        sample.gz_dps = kRefInput[n][5];
        handle_sample(gap_time + (uint64_t)n * EVIVOR_IMU_PERIOD_US, &sample);
        if (n == 0u) {
            assert(sensor_status.gaps == 1u);
            assert(active_window.count == 1u);        /* old partial window discarded */
            assert(active_window.next_write == 1u);
            assert(active_window.samples_since_emit == 0u);
            assert(preprocess.primed);
            assert(preprocess.decimation_phase == 1u); /* first sample retained at phase 0 */
        }
    }

    assert(sensor_status.samples == 10u);
    assert(sensor_status.decimated == 4u);            /* 2 before, gap sample, 5th post-gap */
    assert(active_window.count == 2u);                /* only retained samples enter the window */
    assert(active_window.next_write == 2u);
    assert(preprocess.decimation_phase == 1u);

    /* State must equal a filter freshly reset and primed with the gap sample,
     * i.e. the pre-gap history was discarded. */
    static evivor_preprocess_t fresh;
    evivor_preprocess_reset(&fresh);
    float fresh_out[EVIVOR_WINDOW_CHANNELS];
    assert(evivor_preprocess_push(&fresh, kRefInput[0], fresh_out));
    for (uint32_t n = 1; n < 5u; ++n) {
        float ignored[EVIVOR_WINDOW_CHANNELS];
        evivor_preprocess_push(&fresh, kRefInput[n], ignored);
    }
    assert(memcmp(preprocess.state, fresh.state, sizeof(preprocess.state)) == 0);
    assert(preprocess.decimation_phase == fresh.decimation_phase);

    /* Documented first-sample output, then the next retained sample (index 4). */
    close_float(fresh_out[0], kRefInput[0][0]);
    close_float(fresh_out[3], kRefInput[0][3]);
    for (size_t ch = 0; ch < EVIVOR_WINDOW_CHANNELS; ++ch) {
        assert(active_window.values[0][ch] == fresh_out[ch]);
        close_float(active_window.values[0][ch], kRefDecimated[0][ch]);
        close_float(active_window.values[1][ch], kRefDecimated[1][ch]);
    }
    puts("PASS: gap clears window and re-primes SOS state/decimation from first post-gap sample");
}

static uint32_t count_occurrences(const char *needle) {
    uint32_t count = 0;
    for (const char *p = log_output; (p = strstr(p, needle)) != NULL; ++p) count++;
    return count;
}

static void test_wifi_state_machine(void) {
    /* Bounded backoff: 2 s, 4 s, 8 s, ... capped at 60 s. */
    assert(evivor_wifi_backoff_ms(0u) == 2000u);
    assert(evivor_wifi_backoff_ms(1u) == 2000u);
    assert(evivor_wifi_backoff_ms(2u) == 4000u);
    assert(evivor_wifi_backoff_ms(3u) == 8000u);
    assert(evivor_wifi_backoff_ms(4u) == 16000u);
    assert(evivor_wifi_backoff_ms(5u) == 32000u);
    assert(evivor_wifi_backoff_ms(6u) == 60000u);
    assert(evivor_wifi_backoff_ms(100u) == 60000u);

    /* Missing credentials: no radio init, clear WIFI_NOT_CONFIGURED report. */
    reset_fixture();
    evivor_wifi_init();
    assert(evivor_wifi_state() == EVIVOR_WIFI_NOT_CONFIGURED);
    assert(strcmp(evivor_wifi_state_name(), "NOT_CONFIGURED") == 0);
    assert(strstr(log_output, "WIFI_NOT_CONFIGURED") != NULL);
    evivor_wifi_step(0u);
    evivor_wifi_step(60000u);
    assert(evivor_wifi_state() == EVIVOR_WIFI_NOT_CONFIGURED);
    assert(connect_async_calls == 0 && enable_sta_calls == 0);

    /* Radio init failure is reported and never starts a connection. */
    reset_fixture();
    evivor_wifi_set_credentials("home", "secret");
    fake_wifi_init_result = -1;
    evivor_wifi_init();
    assert(evivor_wifi_state() == EVIVOR_WIFI_INIT_FAILED);
    assert(strstr(log_output, "WIFI_INIT_FAILED") != NULL);
    evivor_wifi_step(0u);
    assert(connect_async_calls == 0);

    /* Successful asynchronous join: attempt -> connect -> assigned IP. */
    reset_fixture();
    evivor_wifi_set_credentials("home", "secret");
    evivor_wifi_init();
    assert(evivor_wifi_state() == EVIVOR_WIFI_IDLE);
    assert(strstr(log_output, "WIFI_INIT_OK") != NULL);
    assert(enable_sta_calls == 1);
    fake_wifi_link = CYW43_LINK_JOIN;
    evivor_wifi_step(0u);
    assert(evivor_wifi_state() == EVIVOR_WIFI_CONNECTING);
    assert(connect_async_calls == 1 && strcmp(last_wifi_ssid, "home") == 0);
    assert(last_wifi_auth == CYW43_AUTH_WPA2_MIXED_PSK);
    assert(strstr(log_output, "WIFI_CONNECTING") != NULL);
    evivor_wifi_step(1000u);
    assert(evivor_wifi_state() == EVIVOR_WIFI_CONNECTING && connect_async_calls == 1);
    cyw43_state.netif[CYW43_ITF_STA].ip_addr.addr = 0xC0A80201u; /* 192.168.2.1 */
    fake_wifi_link = CYW43_LINK_UP;
    evivor_wifi_step(2000u);
    assert(evivor_wifi_state() == EVIVOR_WIFI_CONNECTED);
    assert(strcmp(evivor_wifi_ip_address(), "192.168.2.1") == 0);
    assert(count_occurrences("WIFI_CONNECTED | ip=192.168.2.1") == 1u);
    evivor_wifi_step(30000u); /* rate limited: no repeat yet */
    assert(count_occurrences("WIFI_CONNECTED") == 1u);
    evivor_wifi_step(32001u);
    assert(count_occurrences("WIFI_CONNECTED") == 2u);

    /* Link drop: detected, reported once, then a bounded retry. */
    fake_wifi_link = CYW43_LINK_DOWN;
    evivor_wifi_step(40000u);
    assert(evivor_wifi_state() == EVIVOR_WIFI_RETRYING);
    assert(strstr(log_output, "WIFI_DISCONNECTED") != NULL);
    assert(strcmp(evivor_wifi_ip_address(), "") == 0);
    assert(connect_async_calls == 1);
    evivor_wifi_step(41999u);
    assert(evivor_wifi_state() == EVIVOR_WIFI_RETRYING && connect_async_calls == 1);
    fake_wifi_link = CYW43_LINK_JOIN;
    evivor_wifi_step(42000u);
    assert(connect_async_calls == 2);
    assert(evivor_wifi_state() == EVIVOR_WIFI_CONNECTING);

    /* A failed attempt backs off exponentially before retrying. */
    reset_fixture();
    evivor_wifi_set_credentials("home", "secret");
    evivor_wifi_init();
    fake_wifi_link = CYW43_LINK_FAIL;
    evivor_wifi_step(0u);
    assert(evivor_wifi_state() == EVIVOR_WIFI_CONNECTING && connect_async_calls == 1);
    evivor_wifi_step(10u);
    assert(evivor_wifi_state() == EVIVOR_WIFI_RETRYING && connect_async_calls == 1);
    evivor_wifi_step(2009u); /* 2 s backoff has not elapsed */
    assert(connect_async_calls == 1);
    evivor_wifi_step(2010u);
    assert(connect_async_calls == 2 && evivor_wifi_state() == EVIVOR_WIFI_CONNECTING);
    assert(strstr(log_output, "WIFI_RETRYING | attempt=2") != NULL);
    evivor_wifi_step(2020u); /* second attempt also fails */
    assert(evivor_wifi_state() == EVIVOR_WIFI_RETRYING);
    evivor_wifi_step(6019u); /* 4 s backoff has not elapsed */
    assert(connect_async_calls == 2);
    evivor_wifi_step(6020u);
    assert(connect_async_calls == 3);

    puts("PASS: Wi-Fi state machine - missing credentials, init failure, async connect/IP, disconnect, bounded backoff");
}

/* ------------------------------------------------------------------------- */
/* Minimal-demo firmware additions: vitals, health scheduler, HTTP, uploader  */
/* ------------------------------------------------------------------------- */

static const float TEST_TWO_PI = 6.28318530718f;

static void test_ppg_sample(int index, int hr_bpm, float ratio_r, bool invert_red,
                            uint32_t *red, uint32_t *ir) {
    const float phase = TEST_TWO_PI * (float)hr_bpm * (float)index /
                        (60.0f * (float)EVIVOR_VITALS_SAMPLE_HZ);
    const float dc_ir = 50000.0f;
    const float dc_red = 40000.0f;
    const float ac_ir_amp = 0.008f * dc_ir;
    const float pi_ir = (ac_ir_amp / 1.41421356f) / dc_ir;
    float ac_red_amp = ratio_r * pi_ir * dc_red * 1.41421356f;
    if (invert_red) ac_red_amp = -ac_red_amp;
    const float ir_value = dc_ir + ac_ir_amp * sinf(phase);
    const float red_value = dc_red + ac_red_amp * sinf(phase);
    *ir = (uint32_t)(ir_value + 0.5f);
    *red = (uint32_t)(red_value + 0.5f);
}

static void check_valid_ppg(int hr_bpm, float ratio_r, int expect_hr,
                            int expect_spo2) {
    evivor_vitals_t v;
    evivor_vitals_init(&v);
    for (int i = 0; i < (int)EVIVOR_VITALS_WINDOW; ++i) {
        uint32_t red = 0u, ir = 0u;
        test_ppg_sample(i, hr_bpm, ratio_r, false, &red, &ir);
        bool evaluated = false;
        const bool full = evivor_vitals_push(&v, red, ir, &evaluated);
        if (i + 1 < (int)EVIVOR_VITALS_WINDOW) {
            assert(!full && !evaluated && !v.result.evaluated);
        } else {
            assert(full && evaluated && v.result.evaluated);
        }
    }
    assert(v.result.reject_reasons == 0u);
    assert(v.result.hr_valid);
    assert(v.result.hr_bpm >= expect_hr - 1 && v.result.hr_bpm <= expect_hr + 1);
    assert(v.result.spo2_valid);
    assert(v.result.spo2_percent >= expect_spo2 - 1 &&
           v.result.spo2_percent <= expect_spo2 + 1);
}

static void test_vitals_algorithm(void) {
    /* 110 - 25*R: R=0.48 -> 98 %, R=0.80 -> 90 %, R=0.60 -> 95 %. */
    check_valid_ppg(75, 0.48f, 75, 98);
    check_valid_ppg(60, 0.80f, 60, 90);
    check_valid_ppg(150, 0.60f, 150, 95);

    evivor_vitals_t v;
    evivor_vitals_init(&v);
    assert(!evivor_vitals_push(&v, 0u, 0u, NULL)); /* placeholder ignored */
    assert(v.samples_seen == 0u && v.count == 0u);

    /* Rolling evaluation every 25 new samples (1 s at 25 Hz). */
    for (int i = 0; i < (int)EVIVOR_VITALS_WINDOW; ++i) {
        uint32_t red = 0u, ir = 0u;
        test_ppg_sample(i, 75, 0.48f, false, &red, &ir);
        bool evaluated = false;
        assert(evivor_vitals_push(&v, red, ir, &evaluated) ==
               (i + 1 == (int)EVIVOR_VITALS_WINDOW));
        assert(evaluated == (i + 1 == (int)EVIVOR_VITALS_WINDOW));
    }
    assert(v.result.hr_valid && v.result.spo2_valid);
    assert(v.result.hr_quality > 0.9f);
    assert(fabsf(v.result.ratio_r - 0.48f) < 0.03f);
    for (int i = 0; i < (int)EVIVOR_VITALS_EVAL_STEP; ++i) {
        uint32_t red = 0u, ir = 0u;
        test_ppg_sample((int)EVIVOR_VITALS_WINDOW + i, 75, 0.48f, false,
                        &red, &ir);
        bool evaluated = false;
        assert(evivor_vitals_push(&v, red, ir, &evaluated));
        assert(evaluated == (i + 1 == (int)EVIVOR_VITALS_EVAL_STEP));
    }
    assert(v.result.hr_valid && v.result.spo2_valid);

    /* No finger contact: DC level far below tissue range. */
    evivor_vitals_init(&v);
    for (int i = 0; i < (int)EVIVOR_VITALS_WINDOW; ++i) {
        (void)evivor_vitals_push(&v, 1000u, 1000u, NULL);
    }
    assert(v.result.evaluated && !v.result.hr_valid && !v.result.spo2_valid);
    assert((v.result.reject_reasons & EVIVOR_VQ_DC_RANGE) != 0u);

    /* Saturated ADC. */
    evivor_vitals_init(&v);
    for (int i = 0; i < (int)EVIVOR_VITALS_WINDOW; ++i) {
        (void)evivor_vitals_push(&v, 260000u, 260000u, NULL);
    }
    assert(!v.result.hr_valid && !v.result.spo2_valid);
    assert((v.result.reject_reasons & EVIVOR_VQ_DC_RANGE) != 0u);

    /* Finger present but no pulsatile component. */
    evivor_vitals_init(&v);
    for (int i = 0; i < (int)EVIVOR_VITALS_WINDOW; ++i) {
        (void)evivor_vitals_push(&v, 40000u, 50000u, NULL);
    }
    assert(!v.result.hr_valid && !v.result.spo2_valid);
    assert((v.result.reject_reasons & EVIVOR_VQ_PERFUSION_RANGE) != 0u);

    /* Red AC far too weak: HR may be valid from IR, SpO2 must not be. */
    evivor_vitals_init(&v);
    for (int i = 0; i < (int)EVIVOR_VITALS_WINDOW; ++i) {
        uint32_t red = 0u, ir = 0u;
        test_ppg_sample(i, 75, 0.02f, false, &red, &ir);
        (void)evivor_vitals_push(&v, red, ir, NULL);
    }
    assert(v.result.hr_valid && !v.result.spo2_valid && v.result.spo2_percent == 0);
    assert((v.result.reject_reasons & EVIVOR_VQ_RED_WEAK) != 0u);

    /* Inverted red pulse: red/IR do not agree, SpO2 rejected. */
    evivor_vitals_init(&v);
    for (int i = 0; i < (int)EVIVOR_VITALS_WINDOW; ++i) {
        uint32_t red = 0u, ir = 0u;
        test_ppg_sample(i, 75, 0.48f, true, &red, &ir);
        (void)evivor_vitals_push(&v, red, ir, NULL);
    }
    assert(v.result.hr_valid && !v.result.spo2_valid);
    assert((v.result.reject_reasons & EVIVOR_VQ_UNCORRELATED) != 0u);

    /* Ratio of ratios outside the accepted range (R = 3.0). */
    evivor_vitals_init(&v);
    for (int i = 0; i < (int)EVIVOR_VITALS_WINDOW; ++i) {
        uint32_t red = 0u, ir = 0u;
        test_ppg_sample(i, 75, 3.0f, false, &red, &ir);
        (void)evivor_vitals_push(&v, red, ir, NULL);
    }
    assert(v.result.hr_valid && !v.result.spo2_valid);
    assert((v.result.reject_reasons & EVIVOR_VQ_RATIO_RANGE) != 0u);

    /* Irregular beat spacing (alternating 16/28-sample periods): rejected. */
    evivor_vitals_init(&v);
    float phase = 0.0f;
    for (int i = 0; i < (int)EVIVOR_VITALS_WINDOW; ++i) {
        const float period = ((i / 20) % 2 == 0) ? 16.0f : 28.0f;
        const float ir_value = 50000.0f + 400.0f * sinf(phase);
        const float red_value = 40000.0f + 100.0f * sinf(phase);
        phase += TEST_TWO_PI / period;
        (void)evivor_vitals_push(&v, (uint32_t)(red_value + 0.5f),
                                 (uint32_t)(ir_value + 0.5f), NULL);
    }
    assert(v.result.evaluated && !v.result.hr_valid && !v.result.spo2_valid);
    assert((v.result.reject_reasons & EVIVOR_VQ_IRREGULAR) != 0u);

    puts("PASS: MAX30102 HR/SpO2 estimator - synthetic 60/75/150 bpm, rolling window, contact/perfusion/irregularity/ratio quality gates");
}

typedef struct {
    bool sensor_init_result;
    int sensor_init_calls;
    int read_returns_error;
    int fifo_available;
    int sample_index;
    int read_calls;
    ds18b20_result_t start_result;
    int start_calls;
    int read_temp_calls;
    ds18b20_result_t read_temp_result;
    float temp_c;
    int temp_init_calls;
    ds18b20_result_t temp_init_result;
} fake_health_env_t;

static bool fake_health_sensor_init(void *ctx) {
    fake_health_env_t *env = (fake_health_env_t *)ctx;
    env->sensor_init_calls++;
    return env->sensor_init_result;
}

static int fake_health_sensor_read(void *ctx, evivor_vitals_sample_t *samples,
                                   size_t capacity) {
    fake_health_env_t *env = (fake_health_env_t *)ctx;
    env->read_calls++;
    if (env->read_returns_error > 0) {
        env->read_returns_error--;
        return -1;
    }
    int count = env->fifo_available;
    if (count > (int)capacity) count = (int)capacity;
    for (int i = 0; i < count; ++i) {
        uint32_t red = 0u, ir = 0u;
        test_ppg_sample(env->sample_index, 75, 0.48f, false, &red, &ir);
        env->sample_index++;
        samples[i].red = red;
        samples[i].ir = ir;
    }
    env->fifo_available -= count;
    return count;
}

static ds18b20_result_t fake_health_temp_init(void *ctx) {
    fake_health_env_t *env = (fake_health_env_t *)ctx;
    env->temp_init_calls++;
    return env->temp_init_result;
}

static ds18b20_result_t fake_health_temp_start(void *ctx) {
    fake_health_env_t *env = (fake_health_env_t *)ctx;
    env->start_calls++;
    return env->start_result;
}

static ds18b20_result_t fake_health_temp_read(void *ctx, float *temperature_c) {
    fake_health_env_t *env = (fake_health_env_t *)ctx;
    env->read_temp_calls++;
    if (env->read_temp_result != DS18B20_OK) return env->read_temp_result;
    *temperature_c = env->temp_c;
    return DS18B20_OK;
}

static void setup_health_env(fake_health_env_t *env, evivor_health_io_t *io) {
    memset(env, 0, sizeof(*env));
    env->temp_init_result = DS18B20_OK;
    env->start_result = DS18B20_NO_DEVICE;
    env->read_temp_result = DS18B20_OK;
    env->temp_c = 36.5f;
    io->ctx = env;
    io->max30102_init = fake_health_sensor_init;
    io->max30102_read = fake_health_sensor_read;
    io->ds18b20_init = fake_health_temp_init;
    io->ds18b20_start = fake_health_temp_start;
    io->ds18b20_read = fake_health_temp_read;
}

static void test_health_scheduler(void) {
    reset_fixture();
    fake_health_env_t env;
    evivor_health_io_t io;
    setup_health_env(&env, &io);
    evivor_health_t health;
    evivor_health_snapshot_t snap;

    env.temp_init_result = DS18B20_INIT_ERROR;
    evivor_health_init(&health, &io);
    evivor_health_step(&health, 0u, &snap);
    assert(!health.temp_initialized && env.start_calls == 0);
    assert(snap.temp_state == EVIVOR_TEMP_INIT_ERROR);
    assert(strstr(log_output, "DS18B20=INIT_ERROR | phase=init") != NULL);

    reset_fixture();
    setup_health_env(&env, &io);
    evivor_health_init(&health, &io);
    assert(env.temp_init_calls == 1);

    evivor_health_step(&health, 0u, &snap);
    assert(env.sensor_init_calls == 1 && !health.sensor_online && !snap.sensor_online);
    assert(env.start_calls == 1 && !snap.temp_valid && !snap.vitals_fresh);
    assert(snap.temp_state == EVIVOR_TEMP_NO_DEVICE);
    assert(strstr(log_output, "MAX30102=OFFLINE") != NULL);
    assert(strstr(log_output, "DS18B20=NO_DEVICE | phase=conversion_start") != NULL);

    evivor_health_step(&health, 1999u, &snap);
    assert(env.sensor_init_calls == 1 && env.start_calls == 1);

    env.sensor_init_result = true;
    evivor_health_step(&health, 2000u, &snap);
    assert(env.sensor_init_calls == 2 && health.sensor_online && snap.sensor_online);
    assert(strstr(log_output, "MAX30102=ONLINE") != NULL);
    assert(env.start_calls == 2);

    /* 200 FIFO samples in batches of 8 -> first analysis at t = 2500 ms. */
    env.fifo_available = 8;
    for (int batch = 0; batch < 25; ++batch) {
        evivor_health_step(&health, 2020u + (uint64_t)batch * 20u, &snap);
        assert(snap.vitals_fresh == (batch == 24));
        if (batch < 24) env.fifo_available = 8;
    }
    assert(snap.vitals_fresh && snap.vitals.hr_valid && snap.vitals.spo2_valid);
    assert(snap.vitals.hr_bpm == 75 && snap.vitals.spo2_percent == 98);
    assert(snap.sensor_online && !snap.temp_valid);

    env.start_result = DS18B20_OK;
    evivor_health_step(&health, 4000u, &snap);
    assert(env.start_calls == 3 && health.temp_converting && !snap.temp_valid);
    evivor_health_step(&health, 4799u, &snap);
    assert(env.read_temp_calls == 0 && !snap.temp_valid);
    evivor_health_step(&health, 4800u, &snap);
    assert(env.read_temp_calls == 1 && snap.temp_valid);
    assert(fabsf(snap.temp_c - 36.5f) < 0.001f);
    assert(snap.vitals_fresh); /* 4800 - 2500 = 2300 <= 3000 ms */
    assert(strstr(log_output, "TEMP_READING | c=36.50") != NULL);

    /* Vitals expire after 3 s without a new analysis; temperature stays. */
    env.fifo_available = 0;
    evivor_health_step(&health, 5501u, &snap);
    assert(!snap.vitals_fresh && !snap.vitals.hr_valid && !snap.vitals.spo2_valid);
    assert(snap.temp_valid); /* 5501 - 4800 = 701 <= 15000 ms */

    env.start_result = DS18B20_NO_DEVICE;
    evivor_health_step(&health, 4800u + EVIVOR_HEALTH_TEMP_STALE_MS + 1u, &snap);
    assert(!snap.temp_valid);

    /* Three consecutive FIFO errors take the MAX30102 offline and retry init. */
    reset_fixture();
    setup_health_env(&env, &io);
    env.sensor_init_result = true;
    evivor_health_init(&health, &io);
    evivor_health_step(&health, 0u, &snap);
    assert(health.sensor_online && env.sensor_init_calls == 1);
    env.read_returns_error = 3;
    evivor_health_step(&health, 1u, &snap);
    assert(health.sensor_online && health.fifo_errors == 1u);
    evivor_health_step(&health, 2u, &snap);
    assert(health.sensor_online && health.fifo_errors == 2u);
    evivor_health_step(&health, 3u, &snap);
    assert(!health.sensor_online && !snap.sensor_online && !snap.vitals_fresh);
    assert(strstr(log_output, "MAX30102=OFFLINE | reason=read_error") != NULL);
    assert(health.next_sensor_init_ms == 3u + EVIVOR_HEALTH_RETRY_MS);
    const int inits_before = env.sensor_init_calls;
    evivor_health_step(&health, 2002u, &snap);
    assert(env.sensor_init_calls == inits_before);
    evivor_health_step(&health, 2003u, &snap);
    assert(env.sensor_init_calls == inits_before + 1 && health.sensor_online);

    /* Genuine raw DS18B20 readings are not filtered by clinical body-temperature bounds. */
    reset_fixture();
    setup_health_env(&env, &io);
    env.start_result = DS18B20_OK;
    env.temp_c = 22.0f;
    evivor_health_init(&health, &io);
    evivor_health_step(&health, 0u, &snap);
    assert(env.start_calls == 1 && health.temp_converting);
    evivor_health_step(&health, 800u, &snap);
    assert(env.read_temp_calls == 1 && snap.temp_valid && health.temp_have_reading);
    assert(fabsf(snap.temp_c - 22.0f) < 0.001f);
    assert(snap.temp_state == EVIVOR_TEMP_READY && health.temp_rejects == 0u);

    env.temp_c = 0.0f;
    evivor_health_step(&health, 5800u, &snap);
    assert(health.temp_converting);
    evivor_health_step(&health, 6600u, &snap);
    assert(snap.temp_valid && fabsf(snap.temp_c) < 0.001f);

    /* CRC errors remain distinguishable and are retried with bounded backoff. */
    env.temp_c = 36.75f;
    env.read_temp_result = DS18B20_CRC_ERROR;
    evivor_health_step(&health, 11600u, &snap);
    assert(health.temp_converting);
    evivor_health_step(&health, 12400u, &snap);
    assert(!health.temp_converting && health.temp_errors == 1u);
    assert(health.temp_next_start_ms == 12400u + EVIVOR_HEALTH_RETRY_MS);
    assert(snap.temp_state == EVIVOR_TEMP_CRC_ERROR);
    assert(strstr(log_output, "DS18B20=CRC_ERROR | phase=read") != NULL);

    env.read_temp_result = DS18B20_OK;
    env.temp_c = 130.0f;
    evivor_health_step(&health, 14400u, &snap);
    evivor_health_step(&health, 15200u, &snap);
    assert(snap.temp_state == EVIVOR_TEMP_OUT_OF_PHYSICAL_RANGE);
    assert(health.temp_rejects == 1u);
    assert(strstr(log_output, "TEMP_REJECTED | c=130.00 | reason=physical_range") != NULL);

    evivor_health_step(&health, 6600u + EVIVOR_HEALTH_TEMP_STALE_MS + 1u, &snap);
    assert(!snap.temp_valid);

    puts("PASS: health scheduler - MAX30102 retry/FIFO gating, raw DS18B20 range/CRC/missing-device/stale handling");
}

static void test_ds18b20_protocol(void) {
    const uint8_t scratch[9] = {0x60u, 0x01u, 0x4Bu, 0x46u, 0x7Fu,
                                0xFFu, 0x0Cu, 0x10u, 0x14u};
    float temperature_c = 0.0f;
    assert(ds18b20_decode_scratchpad(scratch, &temperature_c) == DS18B20_OK);
    assert(fabsf(temperature_c - 22.0f) < 0.001f);

    uint8_t corrupt[9];
    memcpy(corrupt, scratch, sizeof(corrupt));
    corrupt[8] ^= 0x01u;
    assert(ds18b20_decode_scratchpad(corrupt, &temperature_c) == DS18B20_CRC_ERROR);
    assert(ds18b20_decode_scratchpad(NULL, &temperature_c) == DS18B20_INVALID_ARGUMENT);
    assert(ds18b20_decode_scratchpad(scratch, NULL) == DS18B20_INVALID_ARGUMENT);
    puts("PASS: DS18B20 protocol - 22.00 C decoding, CRC and argument validation");
}

typedef struct {
    int calls;
    bool ok;
    int status;
} http_done_record_t;

static void record_http_done(void *user, bool ok, int status_code) {
    http_done_record_t *record = (http_done_record_t *)user;
    record->calls++;
    record->ok = ok;
    record->status = status_code;
}

static const char *fake_request_body(void) {
    const char *separator = strstr(fake_request, "\r\n\r\n");
    assert(separator != NULL);
    return separator + 4;
}

static void test_http_request_builder(void) {
    char request[512];
    const char *body = "{\"type\":\"FALL\",\"event_id\":\"e1\"}";
    const size_t length = evivor_http_build_request(
        request, sizeof(request), "192.168.1.50", 5000u,
        "/api/v1/device/events", body, "test-key-123");
    assert(length > 0u && length == strlen(request));
    assert(strncmp(request, "POST /api/v1/device/events HTTP/1.1\r\n",
                   strlen("POST /api/v1/device/events HTTP/1.1\r\n")) == 0);
    assert(strstr(request, "Host: 192.168.1.50:5000\r\n") != NULL);
    assert(strstr(request, "Authorization: Device test-key-123\r\n") != NULL);
    assert(strstr(request, "Content-Type: application/json\r\n") != NULL);
    char expected_length[48];
    const int written = snprintf(expected_length, sizeof(expected_length),
                                 "Content-Length: %lu\r\n",
                                 (unsigned long)strlen(body));
    assert(written > 0 && (size_t)written < sizeof(expected_length));
    assert(strstr(request, expected_length) != NULL);
    assert(strstr(request, "Connection: close\r\n\r\n") != NULL);
    assert(strcmp(strstr(request, "\r\n\r\n") + 4, body) == 0);

    assert(evivor_http_build_request(request, sizeof(request), "192.168.1.50",
                                     5000u, "/api/v1/device/events", body,
                                     "bad key") == 0u);
    assert(evivor_http_build_request(request, sizeof(request), "192.168.1.50",
                                     5000u, "/api/v1/device/events", body,
                                     "bad\r\nkey") == 0u);
    assert(evivor_http_build_request(request, sizeof(request), "192.168.1.50",
                                     0u, "/api/v1/device/events", body,
                                     "test-key-123") == 0u);
    assert(evivor_http_build_request(request, sizeof(request), "192.168.1.50",
                                     5000u, "api/v1/device/events", body,
                                     "test-key-123") == 0u);
    assert(evivor_http_build_request(request, sizeof(request), "192.168.1.50",
                                     5000u, "/api/v1/device/events", NULL,
                                     "test-key-123") == 0u);
    char tiny[16];
    assert(evivor_http_build_request(tiny, sizeof(tiny), "192.168.1.50", 5000u,
                                     "/api/v1/device/events", body,
                                     "test-key-123") == 0u);
    assert(tiny[0] == '\0');
    puts("PASS: HTTP request builder - method/path/Host/Device authorization/JSON content-length, header-injection and overflow rejection");
}

static void test_http_state_machine(void) {
    reset_fixture();
    evivor_http_client_t client;
    evivor_http_init(&client);
    assert(!evivor_http_busy(&client));
    http_done_record_t record = {0, false, 0};
    const char *path = "/api/v1/device/events";
    const char *body = "{\"type\":\"FALL\",\"event_id\":\"e1\"}";

    assert(evivor_http_post(&client, "192.0.2.10", 5000u, path, body,
                            "test-key", 1000u, record_http_done, &record));
    assert(evivor_http_busy(&client));
    assert(fake_tcp_new_calls == 1 && fake_tcp_connect_calls == 1);
    assert(fake_tcp_last_port == 5000u && fake_tcp_last_ip == 0xC000020Au);
    assert(fake_request_len == 0u && fake_tcp_write_calls == 0);
    assert(lwip_begin_calls == 1 && lwip_end_calls == 1 && lwip_lock_depth == 0);
    /* A second post while busy is refused without touching lwIP. */
    assert(!evivor_http_post(&client, "192.0.2.10", 5000u, path, body,
                             "test-key", 1001u, record_http_done, &record));
    assert(fake_tcp_new_calls == 1);

    fake_tcp_connected(ERR_OK);
    assert(fake_tcp_write_calls == 1 && fake_tcp_output_calls == 1);
    assert(fake_tcp_last_flags == TCP_WRITE_FLAG_COPY);
    assert(strncmp(fake_request, "POST /api/v1/device/events HTTP/1.1\r\n",
                   strlen("POST /api/v1/device/events HTTP/1.1\r\n")) == 0);
    assert(strstr(fake_request, "Authorization: Device test-key\r\n") != NULL);
    assert(strcmp(fake_request_body(), body) == 0);

    evivor_http_step(&client, 1010u);
    assert(record.calls == 0 && evivor_http_busy(&client));
    const char *created =
        "HTTP/1.1 201 Created\r\nContent-Type: application/json\r\n"
        "Content-Length: 2\r\n\r\n{}";
    fake_tcp_receive(created, strlen(created), false);
    assert(record.calls == 0); /* completion is delivered by step() */
    assert(evivor_http_busy(&client));
    evivor_http_step(&client, 1020u);
    assert(record.calls == 1 && record.ok && record.status == 201);
    assert(!evivor_http_busy(&client));
    assert(fake_tcp_close_calls == 1 && fake_tcp_abort_calls == 0);
    assert(fake_pbuf_free_calls == 1);
    assert(fake_tcp_recved_total == (uint32_t)strlen(created));

    /* Split response headers across two received pbufs. */
    reset_fake_tcp();
    memset(&record, 0, sizeof(record));
    assert(evivor_http_post(&client, "192.0.2.10", 5000u,
                            "/api/v1/device/heartbeat", "{}", "test-key",
                            2000u, record_http_done, &record));
    fake_tcp_connected(ERR_OK);
    const char *part1 = "HTTP/1.1 200 OK\r\nContent-";
    const char *part2 = "Type: application/json\r\n\r\n{}";
    fake_tcp_receive(part1, strlen(part1), false);
    evivor_http_step(&client, 2001u);
    assert(record.calls == 0 && evivor_http_busy(&client));
    fake_tcp_receive(part2, strlen(part2), false);
    evivor_http_step(&client, 2002u);
    assert(record.calls == 1 && record.ok && record.status == 200);

    /* Non-2xx response is a failure carrying the status code. */
    reset_fake_tcp();
    memset(&record, 0, sizeof(record));
    assert(evivor_http_post(&client, "192.0.2.10", 5000u, path, body,
                            "test-key", 3000u, record_http_done, &record));
    fake_tcp_connected(ERR_OK);
    const char *unauthorized =
        "HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\n\r\n";
    fake_tcp_receive(unauthorized, strlen(unauthorized), true);
    evivor_http_step(&client, 3010u);
    assert(record.calls == 1 && !record.ok && record.status == 401);

    /* No response before the 5 s deadline -> timeout failure, abort fallback. */
    reset_fake_tcp();
    memset(&record, 0, sizeof(record));
    fake_tcp_close_result = ERR_MEM;
    assert(evivor_http_post(&client, "192.0.2.10", 5000u, path, body,
                            "test-key", 4000u, record_http_done, &record));
    fake_tcp_connected(ERR_OK);
    evivor_http_step(&client, 4000u + EVIVOR_HTTP_TIMEOUT_MS - 1u);
    assert(record.calls == 0 && evivor_http_busy(&client));
    evivor_http_step(&client, 4000u + EVIVOR_HTTP_TIMEOUT_MS);
    assert(record.calls == 1 && !record.ok && record.status == 0);
    assert(fake_tcp_close_calls == 1 && fake_tcp_abort_calls == 1);
    assert(!evivor_http_busy(&client));
    fake_tcp_close_result = ERR_OK;

    /* lwIP error callback (pcb already freed by stack). */
    reset_fake_tcp();
    memset(&record, 0, sizeof(record));
    assert(evivor_http_post(&client, "192.0.2.10", 5000u, path, body,
                            "test-key", 5000u, record_http_done, &record));
    fake_tcp_error(ERR_MEM);
    evivor_http_step(&client, 5010u);
    assert(record.calls == 1 && !record.ok && record.status == 0);
    assert(fake_tcp_close_calls == 0 && !evivor_http_busy(&client));

    /* Malformed status line and oversized headers fail cleanly. */
    reset_fake_tcp();
    memset(&record, 0, sizeof(record));
    assert(evivor_http_post(&client, "192.0.2.10", 5000u, path, body,
                            "test-key", 6000u, record_http_done, &record));
    fake_tcp_connected(ERR_OK);
    const char *malformed = "NOTHTTP 200 OK\r\n\r\n";
    fake_tcp_receive(malformed, strlen(malformed), false);
    evivor_http_step(&client, 6010u);
    assert(record.calls == 1 && !record.ok);

    reset_fake_tcp();
    memset(&record, 0, sizeof(record));
    assert(evivor_http_post(&client, "192.0.2.10", 5000u, path, body,
                            "test-key", 6100u, record_http_done, &record));
    fake_tcp_connected(ERR_OK);
    char huge[400];
    memset(huge, 'A', sizeof(huge));
    fake_tcp_receive(huge, sizeof(huge), false);
    evivor_http_step(&client, 6110u);
    assert(record.calls == 1 && !record.ok);

    /* Synchronous setup failures: no pcb, connect error, write error, bad IP. */
    reset_fake_tcp();
    memset(&record, 0, sizeof(record));
    fake_tcp_new_fails = true;
    assert(!evivor_http_post(&client, "192.0.2.10", 5000u, path, body,
                             "test-key", 7000u, record_http_done, &record));
    assert(record.calls == 0 && !evivor_http_busy(&client));
    fake_tcp_new_fails = false;

    reset_fake_tcp();
    fake_tcp_connect_result = ERR_MEM;
    assert(!evivor_http_post(&client, "192.0.2.10", 5000u, path, body,
                             "test-key", 7010u, record_http_done, &record));
    assert(!evivor_http_busy(&client) && !fake_pcb_allocated);
    fake_tcp_connect_result = ERR_OK;

    reset_fake_tcp();
    assert(evivor_http_post(&client, "192.0.2.10", 5000u, path, body,
                            "test-key", 7020u, record_http_done, &record));
    fake_tcp_write_result = ERR_MEM;
    fake_tcp_connected(ERR_OK);
    evivor_http_step(&client, 7030u);
    assert(record.calls == 1 && !record.ok && record.status == 0);
    fake_tcp_write_result = ERR_OK;

    reset_fake_tcp();
    assert(!evivor_http_post(&client, "not-an-ip", 5000u, path, body,
                             "test-key", 7040u, record_http_done, &record));
    assert(fake_tcp_new_calls == 0);

    puts("PASS: raw-TCP HTTP client - async connect/write/response, split headers, 2xx/401/timeout/lwIP error, synchronous failures");
}

static void make_snapshot(evivor_health_snapshot_t *snapshot, bool hr_valid,
                          int hr_bpm, bool spo2_valid, int spo2_percent,
                          bool temp_valid, float temp_c) {
    memset(snapshot, 0, sizeof(*snapshot));
    snapshot->sensor_online = true;
    snapshot->vitals_fresh = hr_valid || spo2_valid;
    snapshot->vitals.hr_valid = hr_valid;
    snapshot->vitals.hr_bpm = hr_valid ? hr_bpm : 0;
    snapshot->vitals.spo2_valid = spo2_valid;
    snapshot->vitals.spo2_percent = spo2_valid ? spo2_percent : 0;
    snapshot->temp_valid = temp_valid;
    snapshot->temp_c = temp_valid ? temp_c : 0.0f;
}

static void test_uploader_heartbeat(void) {
    reset_fixture();
    evivor_upload_config_t cfg;
    cfg.host = "192.0.2.10";
    cfg.port = 5000u;
    cfg.api_key = "test-device-key";
    cfg.firmware_version = "evivor-test";
    evivor_upload_init(&uploader, &cfg, 0x01020304u);
    assert(uploader.configured);
    assert(strstr(log_output, "BACKEND=CONFIGURED") != NULL);
    assert(strstr(log_output, "test-device-key") == NULL);

    evivor_health_snapshot_t snap;
    make_snapshot(&snap, true, 72, true, 98, true, 36.5f);

    evivor_upload_step(&uploader, 1000u, false, &snap);
    assert(fake_tcp_connect_calls == 0 && uploader.in_flight == EVIVOR_UPLOAD_NONE);

    evivor_upload_step(&uploader, 2000u, true, &snap);
    assert(uploader.in_flight == EVIVOR_UPLOAD_HEARTBEAT);
    assert(fake_tcp_connect_calls == 1 && fake_tcp_write_calls == 0);
    evivor_upload_step(&uploader, 2010u, true, &snap);
    assert(fake_tcp_connect_calls == 1 && uploader.in_flight == EVIVOR_UPLOAD_HEARTBEAT);

    fake_tcp_connected(ERR_OK);
    assert(fake_tcp_write_calls == 1);
    assert(strncmp(fake_request, "POST /api/v1/device/heartbeat HTTP/1.1\r\n",
                   strlen("POST /api/v1/device/heartbeat HTTP/1.1\r\n")) == 0);
    assert(strstr(fake_request, "Authorization: Device test-device-key\r\n") != NULL);
    const char *body = fake_request_body();
    assert(strstr(body, "\"firmware_version\":\"evivor-test\"") != NULL);
    assert(strstr(body, "\"heart_rate_bpm\":72") != NULL);
    assert(strstr(body, "\"spo2_percent\":98") != NULL);
    assert(strstr(body, "\"body_temperature_c\":36.50") != NULL);
    char expected_length[48];
    const int length_written = snprintf(expected_length, sizeof(expected_length),
                                        "Content-Length: %lu\r\n",
                                        (unsigned long)strlen(body));
    assert(length_written > 0 && (size_t)length_written < sizeof(expected_length));
    assert(strstr(fake_request, expected_length) != NULL);

    const char *created =
        "HTTP/1.1 201 Created\r\nContent-Type: application/json\r\n"
        "Content-Length: 2\r\n\r\n{}";
    fake_tcp_receive(created, strlen(created), false);
    evivor_upload_step(&uploader, 2020u, true, &snap);
    assert(uploader.heartbeats_ok == 1u && uploader.in_flight == EVIVOR_UPLOAD_NONE);
    assert(uploader.next_heartbeat_ms == 2020u + EVIVOR_UPLOAD_HEARTBEAT_MS);
    assert(!evivor_http_busy(&uploader.http));
    assert(strstr(log_output, "HEARTBEAT_OK") != NULL);
    assert(strstr(log_output, "test-device-key") == NULL);

    /* Not due before the 5 s interval; next request at the due time. */
    reset_fake_tcp();
    evivor_upload_step(&uploader, 2020u + EVIVOR_UPLOAD_HEARTBEAT_MS - 1u,
                       true, &snap);
    assert(fake_tcp_new_calls == 0 && fake_tcp_write_calls == 0);
    const uint64_t second_due = uploader.next_heartbeat_ms;
    evivor_upload_step(&uploader, second_due, true, &snap);
    assert(fake_tcp_new_calls == 1 && uploader.in_flight == EVIVOR_UPLOAD_HEARTBEAT);
    fake_tcp_connected(ERR_OK);
    fake_tcp_receive(created, strlen(created), false);
    evivor_upload_step(&uploader, second_due + 10u, true, &snap);
    assert(uploader.heartbeats_ok == 2u);

    /* No genuine/fresh readings available: heartbeat still runs with readings:[] */
    reset_fake_tcp();
    evivor_health_snapshot_t empty;
    memset(&empty, 0, sizeof(empty));
    empty.sensor_online = true;
    empty.vitals_fresh = true; /* analysis ran, but every flag is rejected */
    uint64_t due = uploader.next_heartbeat_ms;
    evivor_upload_step(&uploader, due, true, &empty);
    assert(uploader.in_flight == EVIVOR_UPLOAD_HEARTBEAT && fake_tcp_connect_calls == 1);
    fake_tcp_connected(ERR_OK);
    assert(strcmp(fake_request_body(),
                  "{\"firmware_version\":\"evivor-test\",\"readings\":[]}") == 0);
    fake_tcp_receive(created, strlen(created), false);
    evivor_upload_step(&uploader, due + 10u, true, &empty);
    assert(uploader.heartbeats_ok == 3u && uploader.in_flight == EVIVOR_UPLOAD_NONE);

    /* A genuine raw value below the old clinical range is uploaded unchanged. */
    reset_fake_tcp();
    make_snapshot(&snap, false, 0, false, 0, true, 22.0f);
    snap.vitals_fresh = true;
    due = uploader.next_heartbeat_ms;
    evivor_upload_step(&uploader, due, true, &snap);
    assert(uploader.in_flight == EVIVOR_UPLOAD_HEARTBEAT && fake_tcp_connect_calls == 1);
    fake_tcp_connected(ERR_OK);
    assert(strcmp(fake_request_body(),
                  "{\"firmware_version\":\"evivor-test\",\"readings\":[{\"body_temperature_c\":22.00}]}") == 0);
    fake_tcp_receive(created, strlen(created), false);
    evivor_upload_step(&uploader, due + 10u, true, &snap);
    assert(uploader.heartbeats_ok == 4u);

    /* Stale HR/SpO2 are not uploaded; heartbeat carries no readings. */
    reset_fake_tcp();
    make_snapshot(&snap, true, 72, true, 98, false, 0.0f);
    snap.vitals_fresh = false;
    due = uploader.next_heartbeat_ms;
    evivor_upload_step(&uploader, due, true, &snap);
    assert(uploader.in_flight == EVIVOR_UPLOAD_HEARTBEAT && fake_tcp_connect_calls == 1);
    fake_tcp_connected(ERR_OK);
    assert(strcmp(fake_request_body(),
                  "{\"firmware_version\":\"evivor-test\",\"readings\":[]}") == 0);
    fake_tcp_receive(created, strlen(created), false);
    evivor_upload_step(&uploader, due + 10u, true, &snap);
    assert(uploader.heartbeats_ok == 5u);

    /* Temperature-only genuine reading (MAX30102 absent): only temp is sent. */
    reset_fake_tcp();
    make_snapshot(&snap, false, 0, false, 0, true, 36.5f);
    snap.vitals_fresh = false;
    due = uploader.next_heartbeat_ms;
    evivor_upload_step(&uploader, due, true, &snap);
    assert(uploader.in_flight == EVIVOR_UPLOAD_HEARTBEAT && fake_tcp_connect_calls == 1);
    fake_tcp_connected(ERR_OK);
    assert(strcmp(fake_request_body(),
                  "{\"firmware_version\":\"evivor-test\",\"readings\":[{\"body_temperature_c\":36.50}]}") == 0);
    fake_tcp_receive(created, strlen(created), false);
    evivor_upload_step(&uploader, due + 10u, true, &snap);
    assert(uploader.heartbeats_ok == 6u);

    /* HTTP 500 backoff: 2 s then 4 s, same genuine reading retried. */
    reset_fake_tcp();
    make_snapshot(&snap, true, 80, false, 0, false, 0.0f);
    due = uploader.next_heartbeat_ms;
    evivor_upload_step(&uploader, due, true, &snap);
    assert(uploader.in_flight == EVIVOR_UPLOAD_HEARTBEAT && fake_tcp_connect_calls == 1);
    fake_tcp_connected(ERR_OK);
    const char *server_error =
        "HTTP/1.1 500 Internal Server Error\r\nContent-Length: 0\r\n\r\n";
    fake_tcp_receive(server_error, strlen(server_error), false);
    evivor_upload_step(&uploader, due + 10u, true, &snap);
    assert(uploader.heartbeats_ok == 6u && uploader.failures == 1u);
    assert(uploader.last_error_status == 500);
    assert(uploader.heartbeat_retry_ms == EVIVOR_UPLOAD_RETRY_MIN_MS);
    assert(uploader.next_heartbeat_ms == due + 10u + EVIVOR_UPLOAD_RETRY_MIN_MS);
    assert(strstr(log_output, "UPLOAD_FAILED | kind=HEARTBEAT | status=500") != NULL);

    reset_fake_tcp();
    const uint64_t retry_due = uploader.next_heartbeat_ms;
    evivor_upload_step(&uploader, retry_due - 1u, true, &snap);
    assert(fake_tcp_new_calls == 0);
    evivor_upload_step(&uploader, retry_due, true, &snap);
    assert(fake_tcp_new_calls == 1 && uploader.in_flight == EVIVOR_UPLOAD_HEARTBEAT);
    fake_tcp_connected(ERR_OK);
    fake_tcp_receive(server_error, strlen(server_error), false);
    evivor_upload_step(&uploader, retry_due + 5u, true, &snap);
    assert(uploader.failures == 2u && uploader.heartbeat_retry_ms == 4000u);

    reset_fake_tcp();
    const uint64_t recover_due = uploader.next_heartbeat_ms;
    evivor_upload_step(&uploader, recover_due, true, &snap);
    assert(fake_tcp_new_calls == 1 && uploader.in_flight == EVIVOR_UPLOAD_HEARTBEAT);
    fake_tcp_connected(ERR_OK);
    fake_tcp_receive(created, strlen(created), false);
    evivor_upload_step(&uploader, recover_due + 10u, true, &snap);
    assert(uploader.heartbeats_ok == 7u && uploader.heartbeat_retry_ms == 0u);

    /* Request timeout also surfaces as a bounded retry failure. */
    reset_fake_tcp();
    const uint64_t timeout_at = uploader.next_heartbeat_ms;
    evivor_upload_step(&uploader, timeout_at, true, &snap);
    assert(uploader.in_flight == EVIVOR_UPLOAD_HEARTBEAT);
    evivor_upload_step(&uploader, timeout_at + EVIVOR_HTTP_TIMEOUT_MS, true, &snap);
    assert(uploader.in_flight == EVIVOR_UPLOAD_NONE && uploader.failures == 3u);
    assert(uploader.heartbeat_retry_ms == EVIVOR_UPLOAD_RETRY_MIN_MS);

    /* Empty config keeps uploads disabled (default offline build). */
    evivor_upload_config_t empty_cfg;
    empty_cfg.host = "";
    empty_cfg.port = 5000u;
    empty_cfg.api_key = "";
    empty_cfg.firmware_version = "evivor-test";
    evivor_upload_init(&uploader, &empty_cfg, 0x01020304u);
    assert(!uploader.configured);
    assert(strstr(log_output, "BACKEND=NOT_CONFIGURED") != NULL);
    reset_fake_tcp();
    evivor_upload_on_inference(&uploader, true);
    evivor_upload_step(&uploader, 100000u, true, &snap);
    assert(fake_tcp_new_calls == 0 && !uploader.event_pending);

    puts("PASS: heartbeat uploader - empty-array heartbeat when no genuine vitals, quality-gated fields, 5 s cadence, backoff/timeout, disabled when unconfigured");
}

static void test_uploader_fall_events(void) {
    reset_fixture();
    evivor_upload_config_t cfg;
    cfg.host = "192.0.2.10";
    cfg.port = 5000u;
    cfg.api_key = "test-device-key";
    cfg.firmware_version = "evivor-test";
    evivor_upload_init(&uploader, &cfg, 0x01020304u);
    evivor_health_snapshot_t snap;
    make_snapshot(&snap, true, 70, true, 97, true, 36.6f);

    evivor_upload_on_inference(&uploader, true);
    assert(uploader.event_pending && uploader.event_counter == 1u);
    assert(strcmp(uploader.event_id, "fall-01020304-00000001") == 0);
    for (int i = 0; i < 6; ++i) evivor_upload_on_inference(&uploader, true);
    assert(uploader.event_counter == 1u);
    assert(strcmp(uploader.event_id, "fall-01020304-00000001") == 0);
    assert(count_occurrences("FALL_EVENT_QUEUED") == 1u);

    evivor_upload_step(&uploader, 1000u, true, &snap);
    assert(uploader.in_flight == EVIVOR_UPLOAD_EVENT && fake_tcp_connect_calls == 1);
    fake_tcp_connected(ERR_OK);
    assert(strncmp(fake_request, "POST /api/v1/device/events HTTP/1.1\r\n",
                   strlen("POST /api/v1/device/events HTTP/1.1\r\n")) == 0);
    assert(strstr(fake_request, "Authorization: Device test-device-key\r\n") != NULL);
    assert(strcmp(fake_request_body(),
                  "{\"type\":\"FALL\",\"event_id\":\"fall-01020304-00000001\"}") == 0);

    const char *created = "HTTP/1.1 201 Created\r\nContent-Length: 2\r\n\r\n{}";
    fake_tcp_receive(created, strlen(created), false);
    evivor_upload_step(&uploader, 1010u, true, &snap);
    assert(uploader.events_ok == 1u && !uploader.event_pending);
    assert(strstr(log_output, "FALL_EVENT_DELIVERED | event_id=fall-01020304-00000001") != NULL);
    /* Event has priority; heartbeat starts right after in the same step. */
    assert(uploader.in_flight == EVIVOR_UPLOAD_HEARTBEAT);
    fake_request_len = 0u;
    fake_request[0] = '\0';
    fake_tcp_connected(ERR_OK);
    assert(strncmp(fake_request, "POST /api/v1/device/heartbeat HTTP/1.1\r\n",
                   strlen("POST /api/v1/device/heartbeat HTTP/1.1\r\n")) == 0);
    fake_tcp_receive(created, strlen(created), false);
    evivor_upload_step(&uploader, 1020u, true, &snap);
    assert(uploader.heartbeats_ok == 1u && uploader.in_flight == EVIVOR_UPLOAD_NONE);

    /* Continuous candidate run after delivery does not create another event. */
    evivor_upload_on_inference(&uploader, true);
    assert(uploader.event_counter == 1u && !uploader.event_pending);
    evivor_upload_step(&uploader, 1100u, true, &snap);
    assert(uploader.in_flight == EVIVOR_UPLOAD_NONE);

    /* NORMAL ends the run; the next candidate run gets a unique new id. */
    evivor_upload_on_inference(&uploader, false);
    evivor_upload_on_inference(&uploader, true);
    assert(uploader.event_pending && uploader.event_counter == 2u);
    assert(strcmp(uploader.event_id, "fall-01020304-00000002") == 0);

    /* Failure retry keeps the same event_id and backs off 2 s. */
    reset_fake_tcp();
    evivor_upload_step(&uploader, 1200u, true, &snap);
    assert(uploader.in_flight == EVIVOR_UPLOAD_EVENT);
    fake_tcp_connected(ERR_OK);
    assert(strcmp(fake_request_body(),
                  "{\"type\":\"FALL\",\"event_id\":\"fall-01020304-00000002\"}") == 0);
    const char *server_error =
        "HTTP/1.1 503 Service Unavailable\r\nContent-Length: 0\r\n\r\n";
    fake_tcp_receive(server_error, strlen(server_error), false);
    evivor_upload_step(&uploader, 1210u, true, &snap);
    assert(uploader.event_pending && uploader.events_ok == 1u);
    assert(uploader.event_retry_ms == EVIVOR_UPLOAD_RETRY_MIN_MS);
    assert(uploader.next_request_ms == 1210u + EVIVOR_UPLOAD_RETRY_MIN_MS);
    assert(strcmp(uploader.event_id, "fall-01020304-00000002") == 0);
    assert(strstr(log_output, "UPLOAD_FAILED | kind=FALL_EVENT | event_id=fall-01020304-00000002 | status=503") != NULL);

    reset_fake_tcp();
    evivor_upload_step(&uploader, 1210u + EVIVOR_UPLOAD_RETRY_MIN_MS - 1u,
                       true, &snap);
    assert(fake_tcp_new_calls == 0);
    evivor_upload_step(&uploader, 1210u + EVIVOR_UPLOAD_RETRY_MIN_MS, true, &snap);
    assert(fake_tcp_new_calls == 1 && uploader.in_flight == EVIVOR_UPLOAD_EVENT);
    fake_tcp_connected(ERR_OK);
    assert(strcmp(fake_request_body(),
                  "{\"type\":\"FALL\",\"event_id\":\"fall-01020304-00000002\"}") == 0);
    fake_tcp_receive(created, strlen(created), false);
    evivor_upload_step(&uploader, 1210u + EVIVOR_UPLOAD_RETRY_MIN_MS + 10u,
                       true, &snap);
    assert(!uploader.event_pending && uploader.events_ok == 2u);
    assert(uploader.event_retry_ms == 0u);

    /* A distinct run that starts while a previous event is still pending is
     * queued as a follow-up; duplicate:true (200) on retry counts as delivered. */
    evivor_upload_on_inference(&uploader, false);
    evivor_upload_on_inference(&uploader, true); /* run C -> id 3 */
    assert(uploader.event_pending && uploader.event_counter == 3u);
    reset_fake_tcp();
    evivor_upload_step(&uploader, 3300u, true, &snap);
    assert(uploader.in_flight == EVIVOR_UPLOAD_EVENT);
    fake_tcp_connected(ERR_OK);
    fake_tcp_receive(server_error, strlen(server_error), false);
    evivor_upload_step(&uploader, 3310u, true, &snap);
    assert(uploader.event_pending && uploader.event_counter == 3u);
    evivor_upload_on_inference(&uploader, false);
    evivor_upload_on_inference(&uploader, true); /* run D while C pending */
    assert(uploader.event_followups == 1u && uploader.event_counter == 3u);

    reset_fake_tcp();
    const uint64_t c_retry = 3310u + EVIVOR_UPLOAD_RETRY_MIN_MS;
    evivor_upload_step(&uploader, c_retry, true, &snap);
    assert(uploader.in_flight == EVIVOR_UPLOAD_EVENT);
    fake_tcp_connected(ERR_OK);
    assert(strcmp(fake_request_body(),
                  "{\"type\":\"FALL\",\"event_id\":\"fall-01020304-00000003\"}") == 0);
    const char *duplicate =
        "HTTP/1.1 200 OK\r\nContent-Length: 20\r\n\r\n{\"duplicate\":true}";
    fake_tcp_receive(duplicate, strlen(duplicate), false);
    evivor_upload_step(&uploader, c_retry + 10u, true, &snap);
    assert(uploader.events_ok == 3u);
    assert(uploader.event_pending && uploader.event_counter == 4u);
    assert(uploader.event_followups == 0u);
    assert(strcmp(uploader.event_id, "fall-01020304-00000004") == 0);
    assert(uploader.in_flight == EVIVOR_UPLOAD_EVENT);
    fake_request_len = 0u;
    fake_request[0] = '\0';
    fake_tcp_connected(ERR_OK);
    assert(strcmp(fake_request_body(),
                  "{\"type\":\"FALL\",\"event_id\":\"fall-01020304-00000004\"}") == 0);
    fake_tcp_receive(created, strlen(created), false);
    evivor_upload_step(&uploader, c_retry + 20u, true, &snap);
    assert(!uploader.event_pending && uploader.events_ok == 4u);

    /* Link down queues but does not send; timeout keeps the same pending id. */
    evivor_upload_on_inference(&uploader, false);
    evivor_upload_on_inference(&uploader, true); /* id 5 */
    assert(uploader.event_pending && uploader.event_counter == 5u);
    reset_fake_tcp();
    evivor_upload_step(&uploader, 3400u, false, &snap);
    assert(fake_tcp_new_calls == 0 && uploader.event_pending);
    evivor_upload_step(&uploader, 3410u, true, &snap);
    assert(fake_tcp_new_calls == 1 && uploader.in_flight == EVIVOR_UPLOAD_EVENT);
    evivor_health_snapshot_t no_vitals;
    memset(&no_vitals, 0, sizeof(no_vitals));
    const uint32_t failures_before = uploader.failures;
    evivor_upload_step(&uploader, 3410u + EVIVOR_HTTP_TIMEOUT_MS, true, &no_vitals);
    /* The failed event backs off; the due heartbeat starts with readings:[]. */
    assert(uploader.in_flight == EVIVOR_UPLOAD_HEARTBEAT);
    assert(uploader.event_pending && uploader.failures == failures_before + 1u);
    assert(uploader.event_retry_ms == EVIVOR_UPLOAD_RETRY_MIN_MS);
    assert(strcmp(uploader.event_id, "fall-01020304-00000005") == 0);

    puts("PASS: fall events - one stable event_id per candidate run, no duplicates while continuous, retry/follow-up/timeout preserve id");
}

static void test_pipeline_upload_integration(void) {
    reset_fixture();
    evivor_upload_config_t cfg;
    cfg.host = "192.0.2.10";
    cfg.port = 5000u;
    cfg.api_key = "test-device-key";
    cfg.firmware_version = "evivor-test";
    evivor_upload_init(&uploader, &cfg, 0xCAFEBABEu);

    sample_tick(fake_time);
    assert(sensor_status.online);
    const uint64_t t0 = next_poll_us;

    fake_inference_is_fall = true;
    run_captures(t0, 400u);
    assert(pending_sequence == 1u);
    assert(run_pending_inference());
    assert(inference_calls == 1);
    assert(uploader.event_pending && uploader.event_counter == 1u);
    assert(uploader.fall_run_active);
    assert(strstr(log_output, "FALL_CANDIDATE") != NULL);
    assert(strstr(log_output, "FALL_EVENT_QUEUED | event_id=fall-cafebabe-00000001") != NULL);

    /* Next window still a candidate: same continuous run, no second event. */
    run_captures(t0 + 400u * EVIVOR_IMU_PERIOD_US, 100u);
    assert(pending_sequence == 2u);
    assert(run_pending_inference());
    assert(uploader.event_counter == 1u);
    assert(count_occurrences("FALL_EVENT_QUEUED") == 1u);

    /* Deliver the queued event over the fake raw-TCP link. */
    reset_fake_tcp();
    evivor_upload_step(&uploader, 1000u, true, &health_snapshot);
    assert(uploader.in_flight == EVIVOR_UPLOAD_EVENT);
    fake_tcp_connected(ERR_OK);
    assert(strcmp(fake_request_body(),
                  "{\"type\":\"FALL\",\"event_id\":\"fall-cafebabe-00000001\"}") == 0);
    const char *created = "HTTP/1.1 201 Created\r\nContent-Length: 2\r\n\r\n{}";
    fake_tcp_receive(created, strlen(created), false);
    evivor_upload_step(&uploader, 1010u, true, &health_snapshot);
    assert(!uploader.event_pending && uploader.events_ok == 1u);
    /* Heartbeat starts immediately after the event even with no readings. */
    assert(uploader.in_flight == EVIVOR_UPLOAD_HEARTBEAT);
    fake_request_len = 0u;
    fake_request[0] = '\0';
    fake_tcp_connected(ERR_OK);
    assert(strcmp(fake_request_body(),
                  "{\"firmware_version\":\"evivor-test\",\"readings\":[]}") == 0);
    fake_tcp_receive(created, strlen(created), false);
    evivor_upload_step(&uploader, 1020u, true, &health_snapshot);
    assert(uploader.heartbeats_ok == 1u && uploader.in_flight == EVIVOR_UPLOAD_NONE);

    /* NORMAL ends the candidate run. */
    fake_inference_is_fall = false;
    run_captures(t0 + 500u * EVIVOR_IMU_PERIOD_US, 100u);
    assert(pending_sequence == 3u);
    assert(run_pending_inference());
    assert(!uploader.fall_run_active && uploader.event_counter == 1u);

    /* A later candidate window creates a new unique event id. */
    fake_inference_is_fall = true;
    run_captures(t0 + 600u * EVIVOR_IMU_PERIOD_US, 100u);
    assert(pending_sequence == 4u);
    assert(run_pending_inference());
    assert(uploader.event_pending && uploader.event_counter == 2u);
    assert(strcmp(uploader.event_id, "fall-cafebabe-00000002") == 0);
    assert(count_occurrences("FALL_EVENT_QUEUED") == 2u);

    puts("PASS: on-device inference -> uploader integration - FALL_CANDIDATE creates exactly one stable event per continuous run");
}

int main(void) {
    test_sensor_initialization();
    test_sensor_reads();
    test_acquisition();
    test_windows();
    test_filter_reference();
    test_integration();
    test_gap_resets_filter_state();
    test_wifi_state_machine();
    test_vitals_algorithm();
    test_health_scheduler();
    test_ds18b20_protocol();
    test_http_request_builder();
    test_http_state_machine();
    test_uploader_heartbeat();
    test_uploader_fall_events();
    test_pipeline_upload_integration();
    puts("HOST_TEST_SUMMARY | suites=16/16 | actual production C with mocked Pico/I2C/CYW43/lwIP APIs");
    puts("NOT VERIFIED: real hardware timing, sensor axes/mounting, model accuracy on live data, real Wi-Fi RF, real MAX30102/DS18B20 readings");
    return 0;
}
