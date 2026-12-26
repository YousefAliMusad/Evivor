@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\prepare_tflm.ps1"
if errorlevel 1 (
  echo.
  echo TFLM dependency preparation failed. Read the message above.
  pause
  exit /b 1
)
echo.
echo TFLM dependency is ready. You can now open/import this folder in VS Code.
pause
