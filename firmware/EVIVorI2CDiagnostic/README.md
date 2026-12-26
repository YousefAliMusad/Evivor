# EVIVor I2C Diagnostic — Pico 2 W

This is a separate diagnostic firmware project. It does **not** modify the main EVIVor firmware source.

## What it checks

It uses the pin/bus configuration found in the uploaded EVIVor source:

- I2C controller: `i2c0`
- SDA: GP4, physical pin 6
- SCL: GP5, physical pin 7
- MPU6050: address `0x68`, WHO_AM_I register `0x75`, expected ID `0x68`
- MAX30102: address `0x57`, PART_ID register `0xFF`, expected ID `0x15`

It checks both sensors at 100 kHz and 400 kHz, repeating every few seconds. It reads only the documented identity registers; it does not configure or write sensor registers.

## Safety before flashing

1. Keep the DS18B20 disconnected for this test.
2. Power off/unplug the Pico before changing any wires.
3. Verify common GND and 3.3 V supply.
4. Do not connect 5 V to Pico GPIO pins.
5. Ensure the MAX30102 breakout board is rated for the 3.3 V supply used.

## Build in VS Code

1. Extract this folder to `D:\EVIVor\firmware\i2c_diagnostic`.
2. Open that folder in VS Code (not the parent workspace).
3. Let the Raspberry Pi Pico extension configure the project.
4. Select board `pico2_w` if prompted.
5. Build the target `evivor_i2c_diagnostic`.
6. The generated UF2 should be at `build\evivor_i2c_diagnostic.uf2`.

The project is configured for Pico SDK 2.3.1 and toolchain 15_2_Rel1, matching the uploaded project's CMake settings. The build must still be performed on your Windows setup, where that SDK/toolchain is installed.

## Flash and view output

1. Close the Serial Monitor.
2. Disconnect USB.
3. Hold BOOTSEL while reconnecting USB.
4. Copy `build\evivor_i2c_diagnostic.uf2` to the `RPI-RP2` drive.
5. Reopen Serial Monitor on the Pico COM port at 115200 baud.

Expected successful output includes:

```text
MPU6050 @ 0x68: ACK, WHO_AM_I=0x68, expected=0x68: IDENTITY MATCH
MAX30102 @ 0x57: ACK, PART_ID=0x15, expected=0x15: IDENTITY MATCH
```

Interpretation:

- Detected at 100 kHz and 400 kHz: basic I2C connection and identity checks pass at both tested speeds.
- Detected at 100 kHz but not 400 kHz: investigate pull-ups, wiring length/capacitance, and bus speed.
- Not detected at either speed: check power, ground, SDA/SCL, GPIO assignment, module orientation, and module compatibility.
- ACK but wrong identity: a device responds at that address, but its reported ID differs from the expected chip ID. Record the raw ID; do not assume it is a genuine sensor.
- SDA or SCL reads LOW continuously: likely a bus wiring, power, short, or device-held-line issue.

## Restore the main firmware

Flashing the diagnostic UF2 temporarily replaces the firmware currently on the Pico. To restore the exact EVIVor UF2 included with the uploaded source archive, use:

`recovery\evivor_from_uploaded_build.uf2`

Flash it using the same BOOTSEL procedure. This recovery binary corresponds to the `build\evivor.uf2` included in the uploaded ZIP. Keep it as a backup before flashing the diagnostic.

## Important findings from the uploaded source

- `include/evivor_config.h` sets DS18B20 to **GP15 (physical pin 20)**, not GP16.
- The main firmware uses I2C0 GP4/GP5 at **400 kHz**.
- The main firmware includes `src/inference_stub.c` and prints that TFLite Micro is not linked. Therefore the real trained fall model is **not integrated** in this uploaded firmware build yet.
- The main firmware only increments `I2C errors` for later read failures after a sensor initialized. Initialization failures do not increment that counter, so `I2C errors=0` does not prove the I2C devices were detected.
