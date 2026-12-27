$ErrorActionPreference = 'Stop'
$root = Join-Path $env:LOCALAPPDATA 'SwingLens\State'
$dest = Join-Path $env:LOCALAPPDATA 'SwingLens\Runner'
$setup = (Resolve-Path installer/Output/SwingLensSetup.exe).Path
function Install-Runner {
    Write-Host 'Launching installer (180 second timeout)'
    $p = Start-Process $setup -ArgumentList '/VERYSILENT','/SUPPRESSMSGBOXES','/NORESTART',('/LOG="' + (Join-Path $env:TEMP 'SwingLens-install.log') + '"'),('/DIR="' + $dest + '"') -PassThru
    if (!$p.WaitForExit(180000)) { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue; throw 'Installer process timed out' }
    $p.Refresh()
    Write-Host "Installer exited: $($p.ExitCode)"
    if ($p.ExitCode -ne 0) { throw "Installer exit $($p.ExitCode)" }
}
function Wait-File($path) {
    Write-Host "Waiting for $path"
    for ($i=0; $i -lt 60; $i++) {
        if (Test-Path $path) { return }
        Start-Sleep 1
    }
    throw "Missing expected state: $path"
}
try {
    Install-Runner
    Wait-File (Join-Path $root 'active.json')
    Wait-File (Join-Path $root 'worker.json')
    $state = Get-Content (Join-Path $root 'active.json') -Raw | ConvertFrom-Json
    $expected = (Get-Content installer/VERSION -Raw).Trim()
    if ($state.current -ne $expected) { throw 'Installed version mismatch' }
    $sentinel = Join-Path $root 'e2e-preserve.txt'
    Set-Content $sentinel 'preserve'
    Remove-Item (Join-Path $root 'worker.json') -Force -ErrorAction SilentlyContinue
    Write-Host 'Reinstall and state preservation test'
    Install-Runner
    if (!(Test-Path $sentinel)) { throw 'Upgrade removed existing state' }
    Wait-File (Join-Path $root 'worker.json')
    if (Test-Path (Join-Path $root 'stop')) { throw 'Upgrade did not resume runner' }
    Write-Host 'Testing stop command'
    & (Join-Path $dest 'python.exe') -I -B (Join-Path $dest 'bootstrap.py') --stop
    if ($LASTEXITCODE -ne 0) { throw 'Stop command failed' }
    Wait-File (Join-Path $root 'stop')
} finally {
    $installLog = Join-Path $env:TEMP 'SwingLens-install.log'
    if (Test-Path $installLog) { Get-Content $installLog -Tail 50 }
    foreach ($name in @('supervisor.log','runner.log','updates.json','worker.json')) {
        $p = Join-Path $root $name
        if (Test-Path $p) { Get-Content $p -Tail 30 }
    }
    if (Test-Path $root) { New-Item (Join-Path $root 'stop') -ItemType File -Force | Out-Null }
}
