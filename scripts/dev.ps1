<#
.SYNOPSIS
    Starts NEXUS Gaming Hub in development mode (Tauri 2 + Vite) on Windows.
.DESCRIPTION
    Ensures Cargo (.cargo\bin) and WinLibs MinGW-w64 (mingw64\bin with gcc, dlltool, windres)
    are explicitly prepended to PATH, and sets a space-free CARGO_TARGET_DIR when the
    workspace path contains spaces (required for GNU windres).
#>
param(
    [switch]$BuildOnly
)

$ErrorActionPreference = 'Stop'

# 1. Ensure Cargo & Rustup toolchain binaries are explicitly on PATH for nested processes (pnpm -> tauri -> cargo)
$cargoBin = Join-Path $env:USERPROFILE '.cargo\bin'
if (Test-Path (Join-Path $cargoBin 'cargo.exe')) {
    if ($env:Path -notlike "*$cargoBin*") {
        $env:Path = "$cargoBin;$env:Path"
    }
    $env:CARGO = Join-Path $cargoBin 'cargo.exe'
}

# 2. Always ensure WinLibs mingw64\bin (containing gcc, dlltool, windres) is on PATH
$winlibsDirs = Get-ChildItem "$env:LOCALAPPDATA\Microsoft\WinGet\Packages\BrechtSanders.WinLibs*" -Directory -ErrorAction SilentlyContinue |
    Sort-Object LastWriteTime -Descending
foreach ($pkg in $winlibsDirs) {
    $mingwBin = Join-Path $pkg.FullName 'mingw64\bin'
    if ((Test-Path (Join-Path $mingwBin 'gcc.exe')) -and (Test-Path (Join-Path $mingwBin 'dlltool.exe'))) {
        if ($env:Path -notlike "*$mingwBin*") {
            $env:Path = "$mingwBin;$env:Path"
        }
        break
    }
}

# Validate required native tools upfront with actionable error messages
foreach ($tool in @('cargo', 'rustc', 'gcc', 'dlltool', 'windres', 'pnpm')) {
    $found = Get-Command $tool -ErrorAction SilentlyContinue
    if (-not $found) {
        throw "Ferramenta obrigatória não encontrada no PATH: '$tool'. Verifique a instalação do Rust, WinLibs MinGW-w64 e pnpm."
    }
}

# 3. Ensure space-free CARGO_TARGET_DIR when workspace path has spaces (GNU windres limitation)
if (-not $env:CARGO_TARGET_DIR -and $PSScriptRoot -match '\s') {
    $env:CARGO_TARGET_DIR = Join-Path $env:LOCALAPPDATA 'NEXUS-build-target'
}

Write-Host "NEXUS Dev Environment:" -ForegroundColor Cyan
Write-Host "  cargo            : $((Get-Command cargo).Source)"
Write-Host "  gcc / dlltool    : $((Get-Command dlltool).Source)"
Write-Host "  CARGO_TARGET_DIR : $($env:CARGO_TARGET_DIR)"

if ($BuildOnly) {
    pnpm --filter @nexus/desktop build
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    cargo build -p nexus-desktop
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} else {
    pnpm --filter @nexus/desktop tauri dev
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
