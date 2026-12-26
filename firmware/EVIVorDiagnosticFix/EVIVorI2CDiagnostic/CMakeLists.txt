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
set(CMAKE_EXPORT_COMPILE_COMMANDS ON)

# Raspberry Pi Pico VS Code extension integration.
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

# Hold stdio_init_all() for up to 30 s until a USB CDC terminal connects.
# This prevents the first diagnostic messages from being discarded before
# the Serial Monitor opens. It follows the Pico SDK's documented setting.
set(PICO_STDIO_USB_CONNECT_WAIT_TIMEOUT_MS 30000)

project(evivor_i2c_diagnostic C CXX ASM)
pico_sdk_init()

# Target 1: USB-only heartbeat. This deliberately does not touch I2C.
# It proves firmware flash + USB CDC + COM-port output independently.
add_executable(evivor_usb_serial_test
    src/usb_serial_test.c
)
target_link_libraries(evivor_usb_serial_test pico_stdlib)
pico_enable_stdio_usb(evivor_usb_serial_test 1)
pico_enable_stdio_uart(evivor_usb_serial_test 0)
pico_add_extra_outputs(evivor_usb_serial_test)

# Target 2: I2C identity test with finite transaction timeouts.
add_executable(evivor_i2c_diagnostic
    src/i2c_diagnostic.c
)
target_link_libraries(evivor_i2c_diagnostic
    pico_stdlib
    hardware_i2c
)
pico_enable_stdio_usb(evivor_i2c_diagnostic 1)
pico_enable_stdio_uart(evivor_i2c_diagnostic 0)
pico_add_extra_outputs(evivor_i2c_diagnostic)
