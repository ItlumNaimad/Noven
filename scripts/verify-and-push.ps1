param(
    [switch]$NoPush,
    [switch]$RequireClean,
    [switch]$AllowMain,
    [switch]$CheckFmt,
    [switch]$AllowMultiDomain,
    [switch]$EnforceSingleDomain,
    [switch]$IgnoreLocks,
    [string]$Agent,
    [string]$Scope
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
if ($AllowMultiDomain) {
    $nodeArgs += '--allow-multi-domain'
}
if ($EnforceSingleDomain) {
    $nodeArgs += '--enforce-single-domain'
}
if ($IgnoreLocks) {
    $nodeArgs += '--ignore-locks'
}
if ($Agent) {
    $nodeArgs += @('--agent', $Agent)
}
if ($Scope) {
    $nodeArgs += @('--scope', $Scope)
}

& node @nodeArgs
exit $LASTEXITCODE
