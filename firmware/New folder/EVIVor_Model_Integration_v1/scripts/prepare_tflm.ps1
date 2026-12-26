$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$Checkout = Join-Path $ProjectRoot "third_party\moonshine-tflm-source"
$TflmCmake = Join-Path $Checkout "micro\third-party\pico-tflmicro\CMakeLists.txt"
$TflmRef = "v0.1.6"

if (Test-Path $TflmCmake) {
    Write-Host "TFLM dependency is already prepared." -ForegroundColor Green
    exit 0
}

if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    throw "Git for Windows is required. Install Git, reopen VS Code, and run this script again."
}

if (Test-Path $Checkout) {
    Write-Host "Removing incomplete TFLM checkout..."
    Remove-Item -Recurse -Force $Checkout
}

Write-Host "Downloading only the RP2350-compatible pico-tflmicro folder..."
git clone --branch $TflmRef --depth 1 --filter=blob:none --sparse https://github.com/moonshine-ai/moonshine.git $Checkout
if ($LASTEXITCODE -ne 0) { throw "Git clone failed with exit code $LASTEXITCODE" }

git -C $Checkout sparse-checkout set --cone micro/third-party/pico-tflmicro
if ($LASTEXITCODE -ne 0) { throw "Git sparse-checkout failed with exit code $LASTEXITCODE" }

if (-not (Test-Path $TflmCmake)) {
    throw "TFLM CMakeLists.txt was not found after checkout."
}

$Commit = (git -C $Checkout rev-parse HEAD).Trim()
Set-Content -Path (Join-Path $ProjectRoot "third_party\TFLM_SOURCE_COMMIT.txt") -Value "moonshine-ai/moonshine ref: $TflmRef`ncommit: $Commit`nPath: micro/third-party/pico-tflmicro`n" -Encoding UTF8
Write-Host "TFLM dependency prepared successfully." -ForegroundColor Green
Write-Host "Commit: $Commit"
