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
# Isolated CI profile and synthetic vault credential; no real broker access.
$profile = Join-Path $env:TEMP 'SwingLens-e2e-profile'
New-Item $profile -ItemType Directory -Force | Out-Null
Set-Content (Join-Path $profile 'nse_symbols.txt') 'NSE:RELIANCE-EQ'
Set-Content (Join-Path $profile 'swinglens_preferences.json') '{"client":"ci-test"}'
Set-Content (Join-Path $profile 'swinglens_fyers_data.py') 'SERVICE = "SwingLens CI fixture"'
$env:SWINGLENS_V7_DIR = $profile
$project = 'https://nnaqqzgjweccatuyanvp.supabase.co'
function Wait-Ready {
    for ($i=0; $i -lt 120; $i++) {
        $markers = @(Get-ChildItem $root -Filter 'ready-*' -File -ErrorAction SilentlyContinue)
        foreach ($m in $markers) {
            $parts = (Get-Content $m.FullName -Raw).Trim().Split(' ')
            if ($parts.Length -eq 2 -and $parts[1] -eq $expected -and (Get-Process -Id ([int]$parts[0]) -ErrorAction SilentlyContinue)) { return }
        }
        Start-Sleep 1
    }
    throw 'Worker did not reach local readiness'
}
try {
    python -c "from keyring.backends.Windows import WinVaultKeyring; WinVaultKeyring().set_password('SwingLens Cloud','$project','sb_secret_ci_fixture_not_real')"
    if ($LASTEXITCODE -ne 0) { throw 'CI vault fixture failed' }
    Install-Runner
    Wait-File (Join-Path $root 'active.json')
    Wait-File (Join-Path $root 'worker.json')
    $state = Get-Content (Join-Path $root 'active.json') -Raw | ConvertFrom-Json
    $expected = (Get-Content installer/VERSION -Raw).Trim()
    if ($state.current -ne $expected) { throw 'Installed version mismatch' }
    Wait-Ready
    $sentinel = Join-Path $root 'e2e-preserve.txt'
    Set-Content $sentinel 'preserve'
    Remove-Item (Join-Path $root 'worker.json') -Force -ErrorAction SilentlyContinue
    Write-Host 'Reinstall and state preservation test'
    Install-Runner
    if (!(Test-Path $sentinel)) { throw 'Upgrade removed existing state' }
    Wait-File (Join-Path $root 'worker.json')
    if (Test-Path (Join-Path $root 'stop')) { throw 'Upgrade did not resume runner' }
    Wait-Ready
    Write-Host 'Testing stop command'
    & (Join-Path $dest 'python.exe') -I -B (Join-Path $dest 'bootstrap.py') --stop
    if ($LASTEXITCODE -ne 0) { throw 'Stop command failed' }
    Wait-File (Join-Path $root 'stop')
} finally {
    $installLog = Join-Path $env:TEMP 'SwingLens-install.log'
    if (Test-Path $installLog) { Get-Content $installLog -Tail 50 }
    python -c "from keyring.backends.Windows import WinVaultKeyring; WinVaultKeyring().delete_password('SwingLens Cloud','$project')"
    foreach ($name in @('supervisor.log','runner.log','startup-trace.log','updates.json','worker.json')) {
        $p = Join-Path $root $name
        if (Test-Path $p) { Get-Content $p -Tail 30 }
    }
    if (Test-Path $root) { New-Item (Join-Path $root 'stop') -ItemType File -Force | Out-Null }
}
