# Run the real updater with a disposable Git origin and no board connection.
$ErrorActionPreference = 'Stop'
$fixture = Join-Path ([IO.Path]::GetTempPath()) ("promin-update-" + [guid]::NewGuid())
$scriptPath = Join-Path $PSScriptRoot '../deploy/k2b/update.ps1'
function Invoke-UpdateCheck {
    $result = & powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File ./deploy/k2b/update.ps1 -CheckOnly @args 2>&1
    if ($LASTEXITCODE) { throw "Update failed: $result" }
    return $result
}
function Save-TestChange($path) {
    Add-Content -LiteralPath $path -Value change
    git add -- $path
    git -c user.name=Test -c user.email=test@example.invalid -c commit.gpgsign=false commit -qm change
    if ($LASTEXITCODE) { throw 'Fixture commit failed' }
}
New-Item -ItemType Directory -Path $fixture | Out-Null
Push-Location $fixture
try {
    git init -q -b main
    git remote add origin .
    New-Item -ItemType Directory -Path deploy/k2b,.promin-local,web | Out-Null
    Set-Content .promin-local/k2-host 'invalid.invalid'
    Copy-Item -LiteralPath $scriptPath -Destination deploy/k2b/update.ps1
    Save-TestChange web/engine.js
    $installed = git rev-parse HEAD
    Set-Content .promin-local/k2-revision $installed
    if (Invoke-UpdateCheck) { throw 'Same revision restarted the show' }
    Save-TestChange README.md
    if (Invoke-UpdateCheck) { throw 'Docs restarted the show' }
    if ((Get-Content .promin-local/k2-revision) -ne $installed) { throw 'Installed SHA changed' }
    Save-TestChange web/engine.js
    Set-Content .promin-local/k2-pause-until ([DateTimeOffset]::Now.AddHours(1).ToString('o'))
    if (Invoke-UpdateCheck) { throw 'Hold ignored' }
    if ((Invoke-UpdateCheck -ActivateRevision (git rev-parse HEAD)) -ne 'build') { throw 'Selected update blocked' }
    $refused = $false
    try { Invoke-UpdateCheck -ActivateRevision $installed } catch { $refused = $true }
    if (!$refused -or (Invoke-UpdateCheck)) { throw 'One-time update did not respect the revision or hold' }
    Set-Content .promin-local/k2-pause-until ([DateTimeOffset]::Now.AddHours(-1).ToString('o'))
    if ((Invoke-UpdateCheck) -ne 'build') { throw 'Missed runtime update after hold' }
    git restore --source=$installed -- web/engine.js
    git -c user.name=Test -c user.email=test@example.invalid -c commit.gpgsign=false commit -qam revert
    if ($LASTEXITCODE) { throw 'Fixture revert failed' }
    if (Invoke-UpdateCheck) { throw 'Reverted runtime change restarted the show' }
    Write-Output 'K2B deployment checks passed'
} finally {
    Pop-Location
    if ((Resolve-Path -LiteralPath $fixture).Path -eq $fixture) {
        Remove-Item -LiteralPath $fixture -Recurse -Force
    }
}
