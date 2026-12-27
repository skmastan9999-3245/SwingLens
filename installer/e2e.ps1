$ErrorActionPreference = 'Stop'
$root = Join-Path $env:LOCALAPPDATA 'SwingLens\State'
$dest = Join-Path $env:LOCALAPPDATA 'SwingLens\Runner'
$setup = (Resolve-Path installer/Output/SwingLensSetup.exe).Path
function Install-Runner {
    $p = Start-Process $setup -ArgumentList '/VERYSILENT','/SUPPRESSMSGBOXES','/NORESTART',('/DIR="' + $dest + '"') -Wait -PassThru
    if ($p.ExitCode -ne 0) { throw "Installer exit $($p.ExitCode)" }
}
function Wait-File($path) {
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
    Install-Runner
    if (!(Test-Path $sentinel)) { throw 'Upgrade removed existing state' }
    if (Test-Path (Join-Path $root 'stop')) { throw 'Upgrade did not resume runner' }
    Wait-File (Join-Path $root 'worker.json')
    & (Join-Path $dest 'python.exe') -I -B (Join-Path $dest 'bootstrap.py') --stop
    if ($LASTEXITCODE -ne 0) { throw 'Stop command failed' }
    Wait-File (Join-Path $root 'stop')
} finally {
    foreach ($name in @('supervisor.log','runner.log','updates.json','worker.json')) {
        $p = Join-Path $root $name
        if (Test-Path $p) { Get-Content $p -Tail 30 }
    }
    if (Test-Path $root) { New-Item (Join-Path $root 'stop') -ItemType File -Force | Out-Null }
}
