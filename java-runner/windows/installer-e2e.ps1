# Runs only on the isolated GitHub Windows VM. Never touch a pre-existing profile.
$ErrorActionPreference='Stop'
if($env:GITHUB_ACTIONS -ne 'true'){throw 'Installer test requires an isolated GitHub Actions VM'}
$root=Join-Path $env:LOCALAPPDATA 'SwingLens'
$v7=Join-Path $env:USERPROFILE 'Lense'
if((Test-Path -LiteralPath $root) -or (Test-Path -LiteralPath $v7)){throw 'Fixture refuses to overwrite an existing profile'}
$setup=(Resolve-Path 'java-runner/windows/Output/SwingLensJavaSetup.exe').Path
$modulePath=$env:PSModulePath
# Simulate the legacy V8 port remaining occupied during a V9 installation.
$legacyListener=[System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback,48631)
$legacyListener.Start()
try{
 New-Item -ItemType Directory -Force -Path $v7|Out-Null
 [IO.File]::WriteAllText((Join-Path $v7 'nse_symbols.txt'),"NSE:TEST-EQ")
 # Setup launches Windows PowerShell 5.1, not PowerShell 7.
 Remove-Item Env:PSModulePath -ErrorAction SilentlyContinue
 $proc=Start-Process -FilePath $setup -ArgumentList '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /SP-' -Wait -PassThru
 if($proc.ExitCode -ne 0){throw "Installer exit $($proc.ExitCode)"}
 $state=Join-Path $root 'StateV9'
 $pair=(Get-Content -LiteralPath (Join-Path $state 'browser.json') -Raw|ConvertFrom-Json).key
 $health=Invoke-RestMethod -Uri 'http://127.0.0.1:48639/v1' -Method Post -ContentType 'application/json' -Headers @{Origin='https://swinglens-two.vercel.app';'X-SwingLens'=$pair} -Body '{"action":"status"}' -TimeoutSec 5
 if($health.protocol -ne 9 -or $health.version -ne '9.0.0'){throw 'Installed worker not running'}
 $env:PSModulePath=$modulePath
 if(!(Get-ScheduledTask -TaskName 'SwingLens Java V9' -ErrorAction SilentlyContinue)){throw 'Startup task missing'}
 $diag=Join-Path $state 'test-diagnostics.json'
 & (Join-Path $root 'JavaV9\windows\Runner-Diagnostics.ps1') -State $state -Output $diag -NoOpen
 $report=Get-Content -LiteralPath $diag -Raw|ConvertFrom-Json
 if($report.bridge -ne 'authenticated V9' -or !$report.legacyPortListening -or !$report.v9PortListening){throw 'V9 diagnostics did not distinguish ports'}
 if((Get-Content -LiteralPath $diag -Raw).Contains($pair)){throw 'Diagnostics disclosed pairing secret'}
 # Actual Node gateway envelope -> installed Java runner -> current-user DPAPI.
 & node tests/fyers-handoff-bridge.mjs $state
 if($LASTEXITCODE -ne 0){throw 'Cross-language FYERS handoff fixture failed'}
 $secured=Get-Content -LiteralPath (Join-Path $state 'fyers.dpapi') -Raw | ConvertTo-SecureString
 $ptr=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($secured)
 try{
  $decoded=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)|ConvertFrom-Json
  if($decoded.clientId -ne 'TESTAPP-100' -or $decoded.accessToken -ne 'CROSS_LANGUAGE_FIXTURE_ONLY'){throw 'Installed runner DPAPI payload mismatch'}
 }finally{[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr);$secured.Dispose();Remove-Variable decoded -ErrorAction SilentlyContinue}
 Remove-Item -LiteralPath (Join-Path $state 'fyers.dpapi') -Force
 $uninstall=Join-Path $root 'JavaV9\unins000.exe'
 Remove-Item Env:PSModulePath -ErrorAction SilentlyContinue
 $proc=Start-Process -FilePath $uninstall -ArgumentList '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART' -Wait -PassThru
 if($proc.ExitCode -ne 0){throw "Uninstall exit $($proc.ExitCode)"}
 $env:PSModulePath=$modulePath
 if(Get-ScheduledTask -TaskName 'SwingLens Java V9' -ErrorAction SilentlyContinue){throw 'Startup task not removed'}
 if(!(Test-Path -LiteralPath (Join-Path $state 'fyers_history.sqlite3'))){throw 'Cache lost after uninstall'}
 Write-Host 'One-click Windows installer, scheduled startup, authenticated health, uninstall and retained cache passed'
}finally{
 $legacyListener.Stop()
 $env:PSModulePath=$modulePath
 if(Test-Path -LiteralPath $root){
  foreach($name in @('java-supervisor.log','java-worker-startup.log')){
   $file=Join-Path (Join-Path $root 'StateV9') $name
   if(Test-Path -LiteralPath $file){Get-Content -LiteralPath $file -Tail 30}
  }
  & 'java-runner/windows/Stop-Runner.ps1' -State (Join-Path $root 'StateV9')
  Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction SilentlyContinue
 }
 Remove-Item -LiteralPath $v7 -Recurse -Force -ErrorAction SilentlyContinue
}
