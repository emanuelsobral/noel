<#
.SYNOPSIS
    Build the offline production Windows executables (desktop and setup).
.DESCRIPTION
    Both Tauri binaries MUST enable custom-protocol. A bare cargo build --release
    must never be distributed: it would attempt to load the Vite development URL.
#>
param(
    [Parameter(Mandatory = $true)]
    [string]$TargetDir
)
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$target = [IO.Path]::GetFullPath($TargetDir)
if ($target -match '\s') { throw 'Use a Cargo target directory without spaces for MinGW windres.' }
$env:CARGO_TARGET_DIR = $target
# Windows PATH entries with a stray quote can prevent Cargo/tauri-winres from
# finding MinGW even when PowerShell resolves it. Put the verified toolchain first.
$windres = Get-Command windres -ErrorAction SilentlyContinue
if ($windres) {
    $env:PATH = (Split-Path -Parent $windres.Source) + ';' + ($env:PATH -replace '"', '')
}

function Invoke-Checked {
    param([string]$Exe, [string[]]$Arguments)
    & $Exe @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Exe failed with exit code $LASTEXITCODE" }
}

Push-Location $repo
try {
    Push-Location 'apps/desktop'
    try {
        Invoke-Checked '.\node_modules\.bin\tsc.cmd' @('--noEmit')
        Invoke-Checked '.\node_modules\.bin\vite.cmd' @('build')
    } finally { Pop-Location }
    Invoke-Checked 'cargo' @('build', '--release', '-p', 'nexus-desktop', '--features', 'custom-protocol', '--offline')
    $env:NOEL_PAYLOAD_EXE = Join-Path $target 'release\nexus-desktop.exe'
    Invoke-Checked 'cargo' @('build', '--release', '-p', 'noel-setup', '--features', 'custom-protocol', '--offline')
    # The installer imports WebView2Loader.dll, so ship it as a single file: the
    # bootstrap embeds both and runs the installer from a private temp folder.
    $env:NOEL_SETUP_EXE = Join-Path $target 'release\noel-setup.exe'
    $env:NOEL_LOADER_DLL = Join-Path $target 'release\WebView2Loader.dll'
    Invoke-Checked 'cargo' @('build', '--release', '-p', 'noel-setup-bootstrap', '--offline')
    Write-Host "Production binaries: $target\release"
    Write-Host "Setup (single file): $target\release\noel-setup-bootstrap.exe"
} finally { Pop-Location }
