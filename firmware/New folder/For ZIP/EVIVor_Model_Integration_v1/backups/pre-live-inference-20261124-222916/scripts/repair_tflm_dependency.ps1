$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$ThirdParty = Join-Path $ProjectRoot "third_party"
$Checkout = Join-Path $ThirdParty "moonshine-tflm-source"
$TflmDir = Join-Path $Checkout "micro\third-party\pico-tflmicro"
$FlatbuffersDir = Join-Path $TflmDir "src\third_party\flatbuffers\include\flatbuffers"
$BufferHeader = Join-Path $FlatbuffersDir "buffer.h"
$FlexHeader = Join-Path $FlatbuffersDir "flexbuffers.h"
$SchemaHeader = Join-Path $TflmDir "src\tensorflow\lite\schema\schema_generated.h"
$TflmRef = "v0.1.6"
$Stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$Backup = Join-Path $ThirdParty "moonshine-tflm-source.stale-backup-$Stamp"

Write-Host "EVIVor TFLM dependency repair" -ForegroundColor Cyan
Write-Host "This repairs only the downloaded third-party TFLM checkout and generated build folder."
Write-Host "Your EVIVor source files and model are not modified."

if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    throw "Git for Windows is required. Install Git, reopen VS Code, and run this script again."
}
New-Item -ItemType Directory -Force -Path $ThirdParty | Out-Null

if (Test-Path $Checkout) {
    Write-Host "Moving the existing TFLM checkout to a backup: $Backup" -ForegroundColor Yellow
    Move-Item -LiteralPath $Checkout -Destination $Backup
}

try {
    Write-Host "Cloning the pinned Moonshine v0.1.6 source..." -ForegroundColor Cyan
    git clone --branch $TflmRef --depth 1 --filter=blob:none --sparse https://github.com/moonshine-ai/moonshine.git $Checkout
    if ($LASTEXITCODE -ne 0) { throw "Git clone failed with exit code $LASTEXITCODE" }

    git -C $Checkout sparse-checkout set --cone micro/third-party/pico-tflmicro
    if ($LASTEXITCODE -ne 0) { throw "Git sparse-checkout failed with exit code $LASTEXITCODE" }

    foreach ($p in @($TflmDir, $BufferHeader, $FlexHeader, $SchemaHeader)) {
        if (-not (Test-Path $p)) { throw "Required TFLM file/folder is missing: $p" }
    }

    $buffer = Get-Content -Raw -LiteralPath $BufferHeader
    $flex = Get-Content -Raw -LiteralPath $FlexHeader
    $schema = Get-Content -Raw -LiteralPath $SchemaHeader

    if ($buffer -notmatch 'template\s*<\s*typename\s+T\s*,\s*typename\s+SizeT\s*=\s*uoffset_t\s*>\s*const\s+T\s*\*\s*GetSizePrefixedRoot') {
        throw "FlatBuffers buffer.h is incompatible: the expected default SizeT template parameter for GetSizePrefixedRoot is missing."
    }
    if ($flex -notmatch 'AsInt32\(\)\s*const') { throw "FlatBuffers flexbuffers.h is too old/incompatible: AsInt32() is missing." }
    if ($flex -notmatch 'size\(\)\s*const\s*\{\s*return\s+len_;\s*\}') { throw "FlatBuffers flexbuffers.h is too old/incompatible: FixedTypedVector::size() is missing." }
    if ($schema -notmatch 'GetSizePrefixedRoot') { throw "TFLite schema header is missing expected generated FlatBuffers accessors." }

    $Commit = (git -C $Checkout rev-parse HEAD).Trim()
    @("moonshine-ai/moonshine ref: $TflmRef", "commit: $Commit", "path: micro/third-party/pico-tflmicro", "FlatBuffers compatibility markers: PASS") |
        Set-Content -LiteralPath (Join-Path $ThirdParty "TFLM_SOURCE_COMMIT.txt") -Encoding UTF8

    $BuildDir = Join-Path $ProjectRoot "build"
    if (Test-Path $BuildDir) {
        Write-Host "Removing the old generated build cache: $BuildDir" -ForegroundColor Yellow
        Remove-Item -Recurse -Force -LiteralPath $BuildDir
    }

    Write-Host "TFLM checkout repaired and compatibility markers verified." -ForegroundColor Green
    Write-Host "Commit: $Commit"
    Write-Host "Next: reopen/import the EVIVor integration project and run Compile Project."
    Write-Host "The backup was preserved at: $Backup"
}
catch {
    Write-Host "Repair failed: $($_.Exception.Message)" -ForegroundColor Red
    if (Test-Path $Checkout) { Remove-Item -Recurse -Force -LiteralPath $Checkout }
    if (Test-Path $Backup) {
        Move-Item -LiteralPath $Backup -Destination $Checkout
        Write-Host "Restored the previous dependency checkout." -ForegroundColor Yellow
    }
    throw
}
