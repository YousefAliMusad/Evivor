# EVIVor RP2350 Model Integration

Standalone Pico 2 W firmware project integrating the EVIVor INT8 1D-CNN model with a replay target and a sensor-driven target.

**Runtime source:** `pico-tflmicro` vendored in Moonshine Micro tag `v0.1.6` (third-party RP2350-oriented fork, not an official TensorFlow/Raspberry Pi release). It is fetched by sparse checkout only. The current environment has not compiled this project because it does not have the Pico SDK or Arm embedded toolchain. A successful build on the user's Windows toolchain is still required.

## Targets

- `evivor_model_replay.uf2`: runs eight recorded raw SisFall validation windows without sensors. Flash this first.
- `evivor.uf2`: sensor-driven firmware calling the same real model. Use only when the physical circuit is wired and checked.

## First-time setup

1. Extract this folder.
2. Double-click `PREPARE_TFLM_DEPENDENCY.cmd`; Git for Windows and internet access are required.
3. Open/import this folder using the Raspberry Pi Pico VS Code extension. Choose `pico2_w`, Pico SDK `2.3.1`, and the installed Arm toolchain.
4. Compile the project.

The project also attempts the pinned sparse checkout during CMake configure if the dependency has not been prepared.

## Replay pass criteria

`REPLAY_SUMMARY | predictions=8/8 | outputs_within_1=8/8 | exact_q=N/8 | result=PASS`

This only verifies embedded model/runtime parity on the eight recorded validation windows. It does not demonstrate real-world fall-detection accuracy at the lower-back mounting position.

## FlatBuffers compatibility repair

If compilation fails in `schema_generated.h`, `flatbuffer_utils.h`, or `flexbuffers.h` with errors such as missing `GetSizePrefixedRoot`, `AsInt32`, `FixedTypedVector::size`, or incompatible `flatbuffers::Vector` template arguments, the generated TFLite schema and the local FlatBuffers headers are mismatched. Close VS Code's build/serial tasks and run `REPAIR_TFLM_DEPENDENCY.cmd` from this project folder. It backs up the existing third-party checkout, fetches the pinned `v0.1.6` source again, verifies the expected FlatBuffers API markers, and removes only the generated `build/` cache. It does not modify EVIVor source files or model data.
