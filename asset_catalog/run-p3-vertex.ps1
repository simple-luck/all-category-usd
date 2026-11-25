param(
    [Parameter(Mandatory=$true)][ValidateRange(1,65535)][int]$ProxyPort,
    [Parameter(Mandatory=$true)][string]$RunName,
    [string]$NodeExecutable = 'node',
    [switch]$ElectronNode
)

$ErrorActionPreference = 'Stop'
if ($RunName -cnotmatch '^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$') { throw 'Invalid run name' }
if (!$env:GOOGLE_APPLICATION_CREDENTIALS) { throw 'Set GOOGLE_APPLICATION_CREDENTIALS to the external credential file.' }
if ($env:P3_VERTEX_APPROVED -ne 'yes') { throw 'Explicit live authorization is required.' }
$prior = @{}
$settings = @{
    HTTP_PROXY = "http://127.0.0.1:$ProxyPort"
    HTTPS_PROXY = "http://127.0.0.1:$ProxyPort"
    NO_PROXY = '127.0.0.1,localhost'
    NODE_USE_ENV_PROXY = '1'
}
if ($ElectronNode) { $settings.ELECTRON_RUN_AS_NODE = '1' }
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
    foreach ($key in $settings.Keys) {
        $prior[$key] = [Environment]::GetEnvironmentVariable($key)
        [Environment]::SetEnvironmentVariable($key,$settings[$key])
    }
    & $NodeExecutable asset_catalog/audit-p3-smoke.mjs "asset_catalog/reports/agent-review/p3-real-api-smoke/private/$RunName" | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "Vertex smoke returned exit code $LASTEXITCODE" }
} finally {
    foreach ($key in $prior.Keys) { [Environment]::SetEnvironmentVariable($key,$prior[$key]) }
    Pop-Location
}
