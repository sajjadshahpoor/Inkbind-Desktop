# Builds InkbindDesktop.exe (onefile) with PyInstaller, then wraps it in a
# Windows installer with Inno Setup. Run from anywhere; paths are resolved
# relative to this script.
#
# Usage:  powershell -ExecutionPolicy Bypass -File desktop\build.ps1

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$venvPython = Join-Path $root ".venv\Scripts\python.exe"

if (-not (Test-Path $venvPython)) {
    Write-Host "Creating virtual environment..."
    python -m venv (Join-Path $root ".venv")
}

Write-Host "Installing dependencies..."
& $venvPython -m pip install --upgrade pip -q
& $venvPython -m pip install -r (Join-Path $root "desktop\requirements.txt") -q

$iconIco = Join-Path $root "assets\icon.ico"
if (-not (Test-Path $iconIco)) {
    Write-Host "Generating app icon..."
    & $venvPython (Join-Path $root "assets\make_icon.py")
}

Write-Host "Cleaning previous build..."
Remove-Item -Recurse -Force (Join-Path $root "build") -ErrorAction SilentlyContinue
Remove-Item -Recurse -Force (Join-Path $root "dist") -ErrorAction SilentlyContinue

Write-Host "Running PyInstaller..."
Push-Location $root
& $venvPython -m PyInstaller `
    --name InkbindDesktop `
    --onefile `
    --windowed `
    --icon (Join-Path $root "assets\icon.ico") `
    --paths server `
    --add-data "web;web" `
    --collect-all pymupdf `
    --noconfirm `
    (Join-Path $root "desktop\app.py")
Pop-Location

$exe = Join-Path $root "dist\InkbindDesktop.exe"
if (-not (Test-Path $exe)) {
    throw "Build failed: $exe was not produced"
}
Write-Host "Built: $exe"

# desktop/app.py's APP_VERSION is the single source of truth for the app
# version - passed to Inno Setup on the command line so installer.iss never
# needs its own copy bumped separately (the two used to drift out of sync).
$appPyContent = Get-Content (Join-Path $root "desktop\app.py") -Raw
$versionMatch = [regex]::Match($appPyContent, 'APP_VERSION\s*=\s*"([^"]+)"')
if (-not $versionMatch.Success) {
    throw "Could not find APP_VERSION in desktop\app.py"
}
$appVersion = $versionMatch.Groups[1].Value
Write-Host "App version: $appVersion"

$iscc = @(
    "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe",
    "C:\Program Files (x86)\Inno Setup 6\ISCC.exe",
    "C:\Program Files\Inno Setup 6\ISCC.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1

if ($iscc) {
    Write-Host "Building installer with Inno Setup..."
    & $iscc "/DMyAppVersion=$appVersion" (Join-Path $root "installer\installer.iss")
    Write-Host "Installer written to installer\output\"
} else {
    Write-Host "Inno Setup not found - skipping installer step. The standalone exe at $exe is ready to run as-is."
}
