<#
.SYNOPSIS
    Starts NEXUS Gaming Hub in development mode (Tauri 2 + Vite) on Windows.
.DESCRIPTION
    Ensures WinLibs MinGW-w64 (if present) is on PATH and sets a space-free
    CARGO_TARGET_DIR when the workspace path contains spaces (required for GNU windres).
#>
param(
    [switch]$BuildOnly
)

$ErrorActionPreference = 'Stop'

if (-not (Get-Command gcc -ErrorAction SilentlyContinue)) {
    $winlibs = Get-ChildItem "$env:LOCALAPPDATA\Microsoft\WinGet\Packages\BrechtSanders.WinLibs*" -Directory -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($winlibs) {
        $binDir = Get-ChildItem $winlibs.FullName -Directory -Recurse -Filter 'bin' | Select-Object -First 1
        if ($binDir) {
            $env:PATH = "$($binDir.FullName);$env:PATH"
        }
    }
}

if (-not $env:CARGO_TARGET_DIR -and $PSScriptRoot -match '\s') {
    $env:CARGO_TARGET_DIR = Join-Path $env:LOCALAPPDATA 'NEXUS-build-target'
    Write-Host "Using space-free CARGO_TARGET_DIR: $env:CARGO_TARGET_DIR" -ForegroundColor Cyan
}

if ($BuildOnly) {
    pnpm --filter @nexus/desktop build
    cargo build -p nexus-desktop
} else {
    pnpm --filter @nexus/desktop tauri dev
}
