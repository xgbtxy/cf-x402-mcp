param([string]$Source = $env:POLY_SIGNALS_PATH, [switch]$Force, [switch]$DryRun)
# Sync public signals JSON to the Worker secret SIGNALS_JSON (only when changed).
if (-not $Source -or -not (Test-Path $Source)) { Write-Host "source not found, skip"; exit 0 }
$src = $Source
$root = Join-Path $PSScriptRoot ".."
$stateDir = Join-Path $root ".wrangler"
$shaFile = Join-Path $stateDir "signals.sha256"
$hash = (Get-FileHash -Algorithm SHA256 $src).Hash
$old = if (Test-Path $shaFile) { (Get-Content $shaFile -Raw).Trim() } else { "" }
if (-not $Force -and $hash -eq $old) { Write-Host "unchanged ($hash), skip"; exit 0 }
if ($DryRun) { Write-Host "[DryRun] would upload SIGNALS_JSON sha256=$hash"; exit 0 }
Push-Location $root
try {
  Get-Content $src -Raw | npx wrangler secret put SIGNALS_JSON
  if ($LASTEXITCODE -ne 0) { throw "wrangler secret put failed ($LASTEXITCODE)" }
} finally { Pop-Location }
New-Item -ItemType Directory -Force $stateDir | Out-Null
Set-Content -Path $shaFile -Value $hash -NoNewline
Write-Host "synced sha256=$hash"
