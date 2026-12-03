param(
    [switch]$NoPush,
    [switch]$RequireClean,
    [switch]$AllowMain,
    [switch]$CheckFmt
)

$ErrorActionPreference = 'Stop'

$nodeArgs = @('scripts/verify-and-push.mjs')
if (-not $NoPush) {
    $nodeArgs += '--push'
}
if ($RequireClean) {
    $nodeArgs += '--require-clean'
}
if ($AllowMain) {
    $nodeArgs += '--allow-main'
}
if ($CheckFmt) {
    $nodeArgs += '--fmt'
}

& node @nodeArgs
exit $LASTEXITCODE
