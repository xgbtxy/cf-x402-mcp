param([string]$Source = $env:POLY_SIGNALS_PATH, [switch]$Force, [switch]$DryRun)
# Sync public signals JSON (pure-ASCII escaped & <= 4800 B for CF Worker secret limit) to SIGNALS_JSON.
if (-not $Source -or -not (Test-Path $Source)) { Write-Host "source not found, skip"; exit 0 }
$root = Join-Path $PSScriptRoot ".."
$stateDir = Join-Path $root ".wrangler"
$shaFile = Join-Path $stateDir "signals.sha256"

function ConvertTo-AsciiJson([object]$InputObj) {
  $json = $InputObj | ConvertTo-Json -Compress -Depth 6
  $sb = [System.Text.StringBuilder]::new($json.Length)
  foreach ($ch in $json.ToCharArray()) {
    $code = [int]$ch
    if ($code -ge 127) { [void]$sb.Append(('\u{0:x4}' -f $code)) } else { [void]$sb.Append($ch) }
  }
  return $sb.ToString()
}

$obj = (Get-Content $Source -Raw -Encoding UTF8) | ConvertFrom-Json
$sorted = @($obj.signals | Sort-Object -Property edge -Descending)
$kept = [System.Collections.Generic.List[object]]::new()
foreach ($s in $sorted) {
  $kept.Add($s)
  $candidate = ConvertTo-AsciiJson ([pscustomobject]@{
    generated_at = $obj.generated_at; disclaimer = $obj.disclaimer; stats = $obj.stats; signals = @($kept)
  })
  if ([System.Text.Encoding]::UTF8.GetByteCount($candidate) -gt 4800) {
    $kept.RemoveAt($kept.Count - 1)
    break
  }
}
$payload = ConvertTo-AsciiJson ([pscustomobject]@{
  generated_at = $obj.generated_at; disclaimer = $obj.disclaimer; stats = $obj.stats; signals = @($kept)
})
$bytes = [System.Text.Encoding]::UTF8.GetByteCount($payload)
$sha = [System.BitConverter]::ToString([System.Security.Cryptography.SHA256]::Create().ComputeHash([System.Text.Encoding]::ASCII.GetBytes($payload))).Replace("-", "")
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
