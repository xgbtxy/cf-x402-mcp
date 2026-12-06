param([string]$Source = $env:POLY_SIGNALS_PATH, [switch]$Force, [switch]$DryRun)
$argsList = @((Join-Path $PSScriptRoot "sync-signals.mjs"))
if ($Source) { $argsList += $Source }
if ($Force) { $argsList += "--force" }
if ($DryRun) { $argsList += "--dry-run" }
& node @argsList
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
