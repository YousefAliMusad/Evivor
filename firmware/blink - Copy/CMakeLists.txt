
# EVIVor Firmware - Raspberry Pi Pico 2 W

cmake_minimum_required(VERSION 3.13)

set(CMAKE_C_STANDARD 11)
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_EXPORT_COMPILE_COMMANDS ON)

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

set(PICO_BOARD pico2_w CACHE STRING "Board type")

include(pico_sdk_import.cmake)

project(evivor C CXX ASM)

pico_sdk_init()

add_executable(evivor
    src/main.c
    src/mpu6050.c
    src/max30102.c
    src/ds18b20.c
    src/imu_window.c
    src/inference_stub.c
)

target_include_directories(evivor PRIVATE
    ${CMAKE_CURRENT_LIST_DIR}/include
)

target_link_libraries(evivor
    pico_stdlib
    hardware_i2c
    hardware_gpio
)

pico_enable_stdio_usb(evivor 1)
pico_enable_stdio_uart(evivor 0)

pico_add_extra_outputs(evivor)
