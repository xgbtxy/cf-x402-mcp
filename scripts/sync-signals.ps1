param([string]$Source = $env:POLY_SIGNALS_PATH, [switch]$Force, [switch]$DryRun)
# Sync public signals JSON (minified & capped <= 4800 B for CF Worker secret limit) to SIGNALS_JSON.
if (-not $Source -or -not (Test-Path $Source)) { Write-Host "source not found, skip"; exit 0 }
$root = Join-Path $PSScriptRoot ".."
$stateDir = Join-Path $root ".wrangler"
$shaFile = Join-Path $stateDir "signals.sha256"
$raw = Get-Content $Source -Raw -Encoding UTF8
$obj = $raw | ConvertFrom-Json
$sorted = @($obj.signals | Sort-Object -Property edge -Descending)
$kept = [System.Collections.Generic.List[object]]::new()
foreach ($s in $sorted) {
  $kept.Add($s)
  $candidate = ([pscustomobject]@{
    generated_at = $obj.generated_at
    disclaimer   = $obj.disclaimer
    stats        = $obj.stats
    signals      = @($kept)
  }) | ConvertTo-Json -Compress -Depth 6
  if ([System.Text.Encoding]::UTF8.GetByteCount($candidate) -gt 4800) {
    $kept.RemoveAt($kept.Count - 1)
    break
  }
}
$payload = ([pscustomobject]@{
  generated_at = $obj.generated_at
  disclaimer   = $obj.disclaimer
  stats        = $obj.stats
  signals      = @($kept)
}) | ConvertTo-Json -Compress -Depth 6
$bytes = [System.Text.Encoding]::UTF8.GetByteCount($payload)
$sha = [System.BitConverter]::ToString([System.Security.Cryptography.SHA256]::Create().ComputeHash([System.Text.Encoding]::UTF8.GetBytes($payload))).Replace("-", "")
$old = if (Test-Path $shaFile) { (Get-Content $shaFile -Raw).Trim() } else { "" }
if (-not $Force -and $sha -eq $old) { Write-Host "unchanged ($sha, $bytes B, $($kept.Count) signals), skip"; exit 0 }
if ($DryRun) { Write-Host "[DryRun] would upload SIGNALS_JSON ($bytes B, $($kept.Count) signals, sha256=$sha)"; exit 0 }
Push-Location $root
try {
  $payload | npx wrangler secret put SIGNALS_JSON
  if ($LASTEXITCODE -ne 0) { throw "wrangler secret put failed ($LASTEXITCODE)" }
} finally { Pop-Location }
New-Item -ItemType Directory -Force $stateDir | Out-Null
Set-Content -Path $shaFile -Value $sha -NoNewline
Write-Host "synced $bytes B ($($kept.Count) signals) sha256=$sha"
