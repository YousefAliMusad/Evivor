@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\repair_tflm_dependency.ps1"
if errorlevel 1 (
  echo.
  echo TFLM dependency repair failed. The previous checkout was preserved/restored where possible.
  pause
  exit /b 1
)
echo.
echo Dependency repair completed. Reopen the project in VS Code and compile again.
pause
