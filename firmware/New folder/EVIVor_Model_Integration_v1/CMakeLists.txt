# == DO NOT EDIT THE FOLLOWING LINES for the Raspberry Pi Pico VS Code Extension to work ==
if(WIN32)
    set(USERHOME $ENV{USERPROFILE})
else()
    set(USERHOME $ENV{HOME})
endif()
set(sdkVersion 2.3.1)
set(toolchainVersion 15_2_Rel1)
set(picotoolVersion 2.3.1)
set(picoVscode ${USERHOME}/.pico-sdk/cmake/pico-vscode.cmake)
if (EXISTS ${picoVscode})
    include(${picoVscode})
endif()
# ====================================================================================
cmake_minimum_required(VERSION 3.13)

set(CMAKE_C_STANDARD 11)
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_EXPORT_COMPILE_COMMANDS ON)

# Raspberry Pi Pico VS Code Extension integration.
if(WIN32)
    set(USERHOME $ENV{USERPROFILE})
else()
    set(USERHOME $ENV{HOME})
endif()
set(sdkVersion 2.3.1)
set(toolchainVersion 15_2_Rel1)
set(picotoolVersion 2.3.1)
set(picoVscode ${USERHOME}/.pico-sdk/cmake/pico-vscode.cmake)
if (EXISTS ${picoVscode})
    include(${picoVscode})
endif()

set(PICO_BOARD pico2_w CACHE STRING "Board type")
include(pico_sdk_import.cmake)
project(evivor_model_integration C CXX ASM)
pico_sdk_init()

# The RP2350-tested TFLM fork is kept as a sparse Git checkout so we fetch only
# the runtime folder, not the rest of the Moonshine repository and its models.
set(EVIVOR_TFLM_REF "v0.1.6" CACHE STRING "Pinned RP2350-tested Moonshine TFLM source tag")
set(EVIVOR_TFLM_CHECKOUT "${CMAKE_CURRENT_LIST_DIR}/third_party/moonshine-tflm-source")
set(EVIVOR_TFLM_DIR "${EVIVOR_TFLM_CHECKOUT}/micro/third-party/pico-tflmicro")
if (NOT EXISTS "${EVIVOR_TFLM_DIR}/CMakeLists.txt")
    find_package(Git QUIET)
    if (NOT GIT_FOUND)
        message(FATAL_ERROR "Git is required for the TFLM dependency. Run PREPARE_TFLM_DEPENDENCY.cmd from the project folder, then configure again.")
    endif()
    message(STATUS "Fetching the RP2350-tested TFLM source (sparse checkout)...")
    if (EXISTS "${EVIVOR_TFLM_CHECKOUT}")
        file(REMOVE_RECURSE "${EVIVOR_TFLM_CHECKOUT}")
    endif()
    execute_process(
        COMMAND "${GIT_EXECUTABLE}" clone --branch "${EVIVOR_TFLM_REF}" --depth 1 --filter=blob:none --sparse
                https://github.com/moonshine-ai/moonshine.git "${EVIVOR_TFLM_CHECKOUT}"
        RESULT_VARIABLE EVIVOR_GIT_CLONE_RESULT
    )
    if (NOT EVIVOR_GIT_CLONE_RESULT EQUAL 0)
        message(FATAL_ERROR "Could not clone the TFLM source. Check internet/Git, then run PREPARE_TFLM_DEPENDENCY.cmd and configure again.")
    endif()
    execute_process(
        COMMAND "${GIT_EXECUTABLE}" -C "${EVIVOR_TFLM_CHECKOUT}" sparse-checkout set --cone micro/third-party/pico-tflmicro
        RESULT_VARIABLE EVIVOR_GIT_SPARSE_RESULT
    )
    if (NOT EVIVOR_GIT_SPARSE_RESULT EQUAL 0)
        message(FATAL_ERROR "Could not sparse-checkout the TFLM folder. Run PREPARE_TFLM_DEPENDENCY.cmd and configure again.")
    endif()
endif()

if (NOT EXISTS "${EVIVOR_TFLM_DIR}/CMakeLists.txt")
    message(FATAL_ERROR "TFLM CMakeLists.txt is missing at ${EVIVOR_TFLM_DIR}.")
endif()
add_subdirectory("${EVIVOR_TFLM_DIR}" "${CMAKE_BINARY_DIR}/pico-tflmicro")

# Explicitly apply the bare-metal C++ settings to the TFLM library as well as
# the EVIVor targets. The RP2350 example uses the same no-RTTI/no-exceptions
# model; this also avoids static-destructor runtime hooks on embedded builds.
target_compile_options(pico-tflmicro PRIVATE
    -Os -ffunction-sections -fdata-sections
    $<$<COMPILE_LANGUAGE:CXX>:-fno-rtti>
    $<$<COMPILE_LANGUAGE:CXX>:-fno-exceptions>
    $<$<COMPILE_LANGUAGE:CXX>:-fno-threadsafe-statics>
    $<$<COMPILE_LANGUAGE:CXX>:-fno-use-cxa-atexit>
)

add_library(evivor_ml STATIC
    src/evivor_inference.cpp
    src/evivor_model_data.cc
)
target_include_directories(evivor_ml PUBLIC ${CMAKE_CURRENT_LIST_DIR}/include)
target_link_libraries(evivor_ml PUBLIC pico-tflmicro)
target_compile_options(evivor_ml PRIVATE
    -Os -ffunction-sections -fdata-sections
    $<$<COMPILE_LANGUAGE:CXX>:-fno-rtti>
    $<$<COMPILE_LANGUAGE:CXX>:-fno-exceptions>
    $<$<COMPILE_LANGUAGE:CXX>:-fno-threadsafe-statics>
    $<$<COMPILE_LANGUAGE:CXX>:-fno-use-cxa-atexit>
)

# Target A: run the real INT8 model against 8 recorded raw SisFall windows.
# No sensors are initialized; this is the first target to flash and test.
add_executable(evivor_model_replay
    src/main_replay.cpp
)
target_include_directories(evivor_model_replay PRIVATE ${CMAKE_CURRENT_LIST_DIR}/include)
target_link_libraries(evivor_model_replay PRIVATE pico_stdlib evivor_ml m)
target_compile_definitions(evivor_model_replay PRIVATE
    PICO_HEAP_SIZE=8192
    PICO_STACK_SIZE=2048
)
target_compile_options(evivor_model_replay PRIVATE
    -Os -ffunction-sections -fdata-sections
    $<$<COMPILE_LANGUAGE:CXX>:-fno-rtti>
    $<$<COMPILE_LANGUAGE:CXX>:-fno-exceptions>
    $<$<COMPILE_LANGUAGE:CXX>:-fno-threadsafe-statics>
    $<$<COMPILE_LANGUAGE:CXX>:-fno-use-cxa-atexit>
)
pico_enable_stdio_usb(evivor_model_replay 1)
pico_enable_stdio_uart(evivor_model_replay 0)
pico_add_extra_outputs(evivor_model_replay)

add_executable(evivor
    src/main_hardware.c
    src/mpu6050.c
    src/imu_window.c
    src/evivor_preprocess.c
    src/evivor_wifi.c
    src/max30102.c
    src/ds18b20.c
    src/ds18b20_protocol.c
    src/evivor_vitals.c
    src/evivor_health.c
    src/evivor_http.c
    src/evivor_upload.c
)
target_include_directories(evivor PRIVATE
    ${CMAKE_CURRENT_LIST_DIR}/include
    ${CMAKE_CURRENT_LIST_DIR}/config
)
target_link_libraries(evivor PRIVATE
    pico_stdlib
    pico_multicore
    pico_sync
    hardware_i2c
    hardware_gpio
    pico_cyw43_arch_lwip_threadsafe_background
    pico_rand
    hardware_sync
    evivor_ml
    m
)
target_compile_definitions(evivor PRIVATE
    PICO_STDIO_USB_CONNECTION_WITHOUT_DTR=1
    PICO_HEAP_SIZE=8192
    PICO_STACK_SIZE=2048
)
target_compile_options(evivor PRIVATE
    -Os -ffunction-sections -fdata-sections
    $<$<COMPILE_LANGUAGE:CXX>:-fno-rtti>
    $<$<COMPILE_LANGUAGE:CXX>:-fno-exceptions>
    $<$<COMPILE_LANGUAGE:CXX>:-fno-threadsafe-statics>
    $<$<COMPILE_LANGUAGE:CXX>:-fno-use-cxa-atexit>
)
pico_enable_stdio_usb(evivor 1)
pico_enable_stdio_uart(evivor 0)
pico_add_extra_outputs(evivor)
