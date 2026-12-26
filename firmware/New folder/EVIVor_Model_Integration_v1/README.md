# EVIVor RP2350 Model Integration

Standalone Pico 2 W firmware project integrating the EVIVor INT8 1D-CNN model with a replay target and a sensor-driven target.

**Runtime source:** `pico-tflmicro` vendored in Moonshine Micro tag `v0.1.6` (third-party RP2350-oriented fork, not an official TensorFlow/Raspberry Pi release). It is fetched by sparse checkout only. The project builds with Pico SDK `2.3.1` and Arm toolchain `15_2_Rel1`; host tests for the non-hardware modules run with `python scripts/run_pipeline_tests.py` (MSVC `cl`). Building, flashing and on-hardware verification are separate steps — a successful build does not prove the sensors or Wi-Fi work on a physical Pico.

## Targets

- `evivor_model_replay.uf2`: runs eight recorded raw SisFall validation windows without sensors. Flash this first.
- `evivor.uf2`: sensor-driven firmware calling the same real model. Use only when the physical circuit is wired and checked.

## First-time setup

1. Extract this folder.
2. Double-click `PREPARE_TFLM_DEPENDENCY.cmd`; Git for Windows and internet access are required.
3. Open/import this folder using the Raspberry Pi Pico VS Code extension. Choose `pico2_w`, Pico SDK `2.3.1`, and the installed Arm toolchain.
4. Compile the project.

The project also attempts the pinned sparse checkout during CMake configure if the dependency has not been prepared.

## Local-LAN judge demo (genuine vitals, SOS, fall candidate)

This demo uses plain HTTP on a trusted local Wi-Fi only. Never send the device
key over public/untrusted Wi-Fi or the internet, and never commit
`include/evivor_secrets.h` or paste its values into logs/chats.

1. **Backend** (on the demo laptop, from `backend/`):

   ```powershell
   $env:SECRET_KEY = "<long random value for this demo session>"
   .\.venv\Scripts\python.exe -m flask --app evivor_api run --host 0.0.0.0 --port 5000
   ```

   If the demo elder has no device in the backend database yet, create one once
   and copy the printed 43-character key (shown only once):

   ```powershell
   .\.venv\Scripts\python.exe -m flask --app evivor_api create-device --elder-phone <elder phone> --serial EVV-DEMO-01
   ```

   Verify from another device on the same Wi-Fi: `GET http://<laptop IPv4>:5000/health`.
   If other devices cannot reach it, allow inbound TCP 5000 in Windows Firewall
   for the active (trusted) network profile from an Administrator PowerShell,
   for example `New-NetFirewallRule -DisplayName "EVIVor demo backend"
   -Direction Inbound -Protocol TCP -LocalPort 5000 -Action Allow`, and make
   sure the Wi-Fi router/hotspot does not block device-to-device traffic
   (client isolation). Use a phone hotspot or trusted router if the venue Wi-Fi
   isolates clients.

2. **Secrets** in `include/evivor_secrets.h` (git-ignored; copy
   `include/evivor_secrets.example.h` if it does not exist):
   - `EVIVOR_WIFI_SSID` / `EVIVOR_WIFI_PASSWORD`: the 2.4 GHz trusted WLAN the
     Pico and phones share.
   - `EVIVOR_BACKEND_HOST`: the laptop's dotted IPv4 Wi-Fi address (`ipconfig`).
   - `EVIVOR_BACKEND_PORT 5000`, `EVIVOR_DEVICE_API_KEY` from `create-device`,
     `EVIVOR_FIRMWARE_VERSION "evivor-demo-1.0"`.

   Empty Wi-Fi values keep Wi-Fi off (`WIFI_NOT_CONFIGURED`); empty host or key
   keeps uploads off (`BACKEND=NOT_CONFIGURED`). The sensor and inference
   pipeline still runs offline.

3. **Build and flash**: `cmake --build build --target evivor`, then copy
   `build/evivor.uf2` to the RP2350 boot drive. The UF2 embeds the device key,
   so keep it local and do not share the file.

4. **Mobile app**: set `EXPO_PUBLIC_API_URL=http://<laptop IPv4>:5000` in
   `mobile-app/.env.local`, restart Expo with a cleared cache (or rebuild the
   APK), and keep both phones on the same trusted Wi-Fi. Log in as the linked
   elder for SOS and as the linked caregiver for live vitals and alerts
   (foreground refresh plus 4 s polling).

5. **Expected serial log** (115200 baud): `WIFI_CONNECTED | ip=...`,
   `MAX30102=ONLINE`, `BACKEND=CONFIGURED | host=... | port=5000`, periodic
   `VITALS | ... HR=..bpm | SpO2=..% | TEMP=..C | TEMP_STATUS=... |
   VITALS_REJECT=0x.. | ... heartbeats=..` and
   `HEARTBEAT_OK | count=..`. A fall candidate logs
   `ML window #... | ... decision=FALL_CANDIDATE`, then
   `FALL_EVENT_QUEUED | event_id=fall-...` and
   `FALL_EVENT_DELIVERED | event_id=fall-... | count=..`. The same `event_id`
   is retried until delivered, so the backend keeps one alert per candidate
   run. `VITALS_REJECT` describes only MAX30102 HR/SpO2 quality; `TEMP_STATUS`
   separately reports WAITING, CONVERTING, READY, INIT_ERROR, NO_DEVICE,
   CRC_ERROR, INVALID_ARGUMENT, or OUT_OF_PHYSICAL_RANGE. The GP2 OneWire bus uses
   `SKIP_ROM`, so it assumes one DS18B20 and an external 4.7 kOhm pull-up to
   3V3. Genuine raw temperatures from -55 to 125 C, including 22.00 C, are
   retained; no clinical body-temperature range is applied. Raw readings are
   not clinically validated. `VITALS` prints `--` for TEMP until a fresh valid
   conversion exists; no placeholder is uploaded. Without fresh readings, the
   authenticated heartbeat continues every 5 s with `readings: []`.

6. **Limits**: SpO2 is a MAX30102 ratio-of-ratios estimate gated by signal
   quality, not a medical measurement. Fall alerts come from the UNVALIDATED
   model and are only for a controlled demo.

## Replay pass criteria

`REPLAY_SUMMARY | predictions=8/8 | outputs_within_1=8/8 | exact_q=N/8 | result=PASS`

This only verifies embedded model/runtime parity on the eight recorded validation windows. It does not demonstrate real-world fall-detection accuracy at the lower-back mounting position.

## FlatBuffers compatibility repair

If compilation fails in `schema_generated.h`, `flatbuffer_utils.h`, or `flexbuffers.h` with errors such as missing `GetSizePrefixedRoot`, `AsInt32`, `FixedTypedVector::size`, or incompatible `flatbuffers::Vector` template arguments, the generated TFLite schema and the local FlatBuffers headers are mismatched. Close VS Code's build/serial tasks and run `REPAIR_TFLM_DEPENDENCY.cmd` from this project folder. It backs up the existing third-party checkout, fetches the pinned `v0.1.6` source again, verifies the expected FlatBuffers API markers, and removes only the generated `build/` cache. It does not modify EVIVor source files or model data.
