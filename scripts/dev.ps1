<#
.SYNOPSIS
    Starts NEXUS Gaming Hub in development mode (Tauri 2 + Vite) on Windows.
.DESCRIPTION
    Unconditionally prepends Cargo (.cargo\bin) and WinLibs MinGW-w64 (mingw64\bin with gcc,
    dlltool, windres) to the process Path, guarantees PATHEXT includes .EXE, sets a space-free
    CARGO_TARGET_DIR when the workspace path contains spaces (required for GNU windres), and
    invokes the Tauri CLI directly via node.exe to avoid pnpm/cmd PATH resolution issues.
#>
param(
    [switch]$BuildOnly
)

$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
$desktopDir = Join-Path $repoRoot 'apps\desktop'

# 1. Resolve required native tool directories
$prependDirs = New-Object System.Collections.Generic.List[string]

$cargoBin = Join-Path $env:USERPROFILE '.cargo\bin'
if (Test-Path (Join-Path $cargoBin 'cargo.exe')) {
    $prependDirs.Add($cargoBin)
    $env:CARGO = Join-Path $cargoBin 'cargo.exe'
}

$winlibsDirs = Get-ChildItem "$env:LOCALAPPDATA\Microsoft\WinGet\Packages\BrechtSanders.WinLibs*" -Directory -ErrorAction SilentlyContinue |
    Sort-Object LastWriteTime -Descending
foreach ($pkg in $winlibsDirs) {
    $mingwBin = Join-Path $pkg.FullName 'mingw64\bin'
    if ((Test-Path (Join-Path $mingwBin 'gcc.exe')) -and (Test-Path (Join-Path $mingwBin 'dlltool.exe'))) {
        $prependDirs.Add($mingwBin)
        break
    }
}

# 2. Rebuild process Path cleanly: required tool dirs FIRST, deduplicated, no stray quotes
$existingParts = ($env:Path -split ';') |
    ForEach-Object { $_.Trim().Trim('"') } |
    Where-Object { -not [string]::IsNullOrWhiteSpace($_) }

$seen = New-Object 'System.Collections.Generic.HashSet[string]' ([System.StringComparer]::OrdinalIgnoreCase)
$finalParts = New-Object System.Collections.Generic.List[string]

foreach ($dir in $prependDirs) {
    if ($seen.Add($dir)) { $finalParts.Add($dir) }
}
foreach ($dir in $existingParts) {
    if ($seen.Add($dir)) { $finalParts.Add($dir) }
}

$cleanPath = $finalParts -join ';'
[System.Environment]::SetEnvironmentVariable('Path', $cleanPath, 'Process')

if ([string]::IsNullOrWhiteSpace($env:PATHEXT) -or ($env:PATHEXT -notlike '*.EXE*')) {
    $env:PATHEXT = '.COM;.EXE;.BAT;.CMD;.VBS;.VBE;.JS;.JSE;.WSF;.WSH;.MSC'
}

# 3. Validate required tools upfront
foreach ($tool in @('cargo', 'rustc', 'gcc', 'dlltool', 'windres', 'node', 'pnpm')) {
    $found = Get-Command $tool -ErrorAction SilentlyContinue
    if (-not $found) {
        throw "Ferramenta obrigatória não encontrada no PATH: '$tool'. Verifique Rust, WinLibs MinGW-w64, Node e pnpm."
    }
}

# 4. Ensure space-free CARGO_TARGET_DIR when workspace path has spaces (GNU windres limitation)
if (-not $env:CARGO_TARGET_DIR -and $repoRoot -match '\s') {
    $env:CARGO_TARGET_DIR = Join-Path $env:LOCALAPPDATA 'NEXUS-build-target'
}
if ($env:CARGO_TARGET_DIR -and -not (Test-Path $env:CARGO_TARGET_DIR)) {
    New-Item -ItemType Directory -Force -Path $env:CARGO_TARGET_DIR | Out-Null
}

Write-Host 'NEXUS Dev Environment:' -ForegroundColor Cyan
Write-Host "  cargo            : $((Get-Command cargo).Source)"
Write-Host "  gcc              : $((Get-Command gcc).Source)"
Write-Host "  dlltool          : $((Get-Command dlltool).Source)"
Write-Host "  windres          : $((Get-Command windres).Source)"
Write-Host "  CARGO_TARGET_DIR : $($env:CARGO_TARGET_DIR)"

if ($BuildOnly) {
    Push-Location $repoRoot
    try {
        pnpm --filter @nexus/desktop build
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
        cargo build -p nexus-desktop
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    } finally {
        Pop-Location
    }
} else {
    $tauriJs = Join-Path $desktopDir 'node_modules\@tauri-apps\cli\tauri.js'
    if (-not (Test-Path $tauriJs)) {
        throw "Tauri CLI não encontrado em '$tauriJs'. Execute 'pnpm install' na raiz primeiro."
    }

    Push-Location $desktopDir
    try {
        & node $tauriJs dev
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    } finally {
        Pop-Location
    }
}
