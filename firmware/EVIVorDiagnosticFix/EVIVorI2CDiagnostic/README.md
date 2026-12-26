# EVIVor Pico 2 W Diagnostic — USB first, then I2C

This revised project creates TWO independent UF2 files:

1. `evivor_usb_serial_test.uf2` — does not touch I2C or sensors. It prints a heartbeat every second. Flash this FIRST to prove USB CDC output and that the new UF2 is actually running.
2. `evivor_i2c_diagnostic.uf2` — prints a heartbeat, then tests the MPU6050 and MAX30102 identity registers at 100 kHz and 400 kHz. I2C transactions have finite 100 ms timeouts, so a stuck bus should not silence the whole program indefinitely.

## Board and pins

- Board: `pico2_w`
- SDK version expected: 2.3.1
- Toolchain expected: 15_2_Rel1
- I2C0 SDA: GP4 (physical pin 6)
- I2C0 SCL: GP5 (physical pin 7)
- MPU6050: 0x68, WHO_AM_I register 0x75, expected 0x68
- MAX30102: 0x57, PART_ID register 0xFF, expected 0x15

## Build

Open this folder itself in VS Code. Let the Raspberry Pi Pico extension configure it as `pico2_w`. Then choose **Raspberry Pi Pico: Compile Project**.

Expected outputs in `build`:

- `evivor_usb_serial_test.uf2`
- `evivor_i2c_diagnostic.uf2`

The exact build directory is the folder you opened plus `\build`. Do not use an older folder with a similar name.

## Test 1: USB serial only (do this first)

1. Close Serial Monitor.
2. Disconnect Pico USB.
3. Hold BOOTSEL and reconnect USB.
4. The Pico 2 W boot drive is named `RP2350`; `INDEX.HTM` and `INFO_UF2.TXT` are normal bootloader files.
5. Copy `build\evivor_usb_serial_test.uf2` to the root of `RP2350`.
6. A valid UF2 should be accepted and the drive should automatically eject/disappear. If it does not, do not assume the firmware was flashed.
7. Wait for the Pico to reboot. Open Serial Monitor on the Pico's normal-mode COM port at 115200 baud.
8. Expected output, repeating every second:

```
EVIVOR_USB_SERIAL_TEST | board=Pico2W/RP2350 | stdio_init=OK | heartbeat=0 | usb_cdc=CONNECTED
```

If this USB-only test does not print, do NOT troubleshoot sensors yet. The issue is firmware flashing, COM-port selection, USB CDC enumeration, or the host terminal connection — not I2C.

The program sets `PICO_STDIO_USB_CONNECT_WAIT_TIMEOUT_MS` to 30000 ms so the initial message is not discarded before the Serial Monitor connects. It also continues printing every second.

## Test 2: I2C

Only after Test 1 prints successfully:

1. Flash `build\evivor_i2c_diagnostic.uf2` using the same BOOTSEL procedure.
2. Reopen Serial Monitor at 115200.
3. Observe the bus levels and identity tests at 100 kHz and 400 kHz.

Expected identity results:

```
MPU6050 @ 0x68: WHO_AM_I=0x68 ... IDENTITY MATCH
MAX30102 @ 0x57: PART_ID=0x15 ... IDENTITY MATCH
```

Interpretation:
- `SDA=1` and `SCL=1` are expected idle bus levels.
- If either line is stuck LOW, power off and inspect shorts, wiring, and sensor/module behavior.
- If both ID reads fail at 100 and 400 kHz, inspect sensor power, GND, SDA/SCL wiring, and breakout-board pull-ups.
- If IDs mismatch, record the returned ID. Do not assume the board is the expected sensor.
- If both match at 100 kHz but not 400 kHz, keep the bus at 100 kHz for initial bring-up and inspect pull-ups/wire length.

## Restore original EVIVor firmware

The original uploaded EVIVor build is preserved at:

`recovery\evivor_from_uploaded_build.uf2`

Flash it with BOOTSEL in the same way when finished.

## Safety

- Disconnect USB before changing wires.
- Keep DS18B20 disconnected until its 4.7 kΩ pull-up resistor is available.
- Do not connect 5 V to Pico GPIO pins.
- Confirm the MAX30102 breakout supports the 3.3 V supply used.
