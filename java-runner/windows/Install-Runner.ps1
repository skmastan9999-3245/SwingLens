param([string]$App=(Split-Path -Parent $PSScriptRoot),
 [string]$Root=(Join-Path $env:LOCALAPPDATA 'SwingLens'),
 [string]$V7=(Join-Path $env:USERPROFILE 'Lense'),
 [switch]$TestOnly,[switch]$NoBrowser)
$ErrorActionPreference='Stop'
$State=Join-Path $Root 'StateV9'
$oldState=Join-Path $Root 'State'
$oldStop=Join-Path $oldState 'stop'
$java=Join-Path $App 'runtime\bin\java.exe'
$javaw=Join-Path $App 'runtime\bin\javaw.exe'
$jar=Join-Path $App 'app\runner-9.0.0-SNAPSHOT.jar'
$pub=Join-Path $App 'release-v9.pub'
foreach($p in @($java,$javaw,$jar)){if(!(Test-Path -LiteralPath $p -PathType Leaf)){throw 'Incomplete Java package'}}
$stoppedLegacy=$false
$registered=$false
try {
 if(!$TestOnly){
  # V8's documented stop marker prevents its startup shortcut from restarting it.
  if((Test-Path -LiteralPath $oldState) -and !(Test-Path -LiteralPath $oldStop)){
   New-Item -ItemType File -Path $oldStop -Force|Out-Null
   $stoppedLegacy=$true
  }
  $task=Get-ScheduledTask -TaskName 'SwingLens Java V9' -ErrorAction SilentlyContinue
  if($task){& (Join-Path $PSScriptRoot 'Stop-Runner.ps1') -State $State}
  for($i=0;$i -lt 60;$i++){
   if(!(Get-NetTCPConnection -LocalPort 48639 -State Listen -ErrorAction SilentlyContinue)){break}
   Start-Sleep -Seconds 1
  }
  if(Get-NetTCPConnection -LocalPort 48639 -State Listen -ErrorAction SilentlyContinue){throw 'V9 port 48639 is already in use. Stop the existing V9 task and retry.'}
 }
 & $java -jar $jar --migrate $V7 $oldState $State
 if($LASTEXITCODE -ne 0){throw 'Cache migration failed; existing data was retained'}
 if(!$TestOnly){
  try {& (Join-Path $PSScriptRoot 'Migrate-Credentials.ps1') -V7 $V7 -State $State}
  catch {Write-Warning 'Legacy credential migration unavailable. Use Save-FyersCredentials.ps1.'}
 }
 Remove-Item -LiteralPath (Join-Path $State 'stop') -ErrorAction SilentlyContinue
 if($TestOnly){return}
 function Q([string]$s){if($s.Contains('"') -or $s.EndsWith('\')){throw 'Unsupported path'};return '"'+$s+'"'}
 $argsLine="-jar $(Q $jar) --supervise $(Q $State) $(Q $jar) $(Q $pub)"
 $user=[Security.Principal.WindowsIdentity]::GetCurrent().Name
 $action=New-ScheduledTaskAction -Execute $javaw -Argument $argsLine -WorkingDirectory $App
 $trigger=New-ScheduledTaskTrigger -AtLogOn -User $user
 $principal=New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
 $settings=New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
 Register-ScheduledTask -TaskName 'SwingLens Java V9' -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force|Out-Null
 $registered=$true
 Start-ScheduledTask -TaskName 'SwingLens Java V9'
 $pair=(Get-Content -LiteralPath (Join-Path $State 'browser.json') -Raw|ConvertFrom-Json).key
 $headers=@{Origin='https://swinglens-two.vercel.app';'X-SwingLens'=$pair}
 $ready=$false
 for($i=0;$i -lt 60;$i++){
  try{
   $health=Invoke-RestMethod -Uri 'http://127.0.0.1:48639/v1' -Method Post -ContentType 'application/json' -Headers $headers -Body '{"action":"status"}' -TimeoutSec 2
   if($health.protocol -eq 9 -and (Test-Path -LiteralPath (Join-Path $State 'worker-confirmed.json'))){$ready=$true;break}
  }catch{}
  Start-Sleep -Seconds 1
 }
 if(!$ready){throw 'V9 startup health check failed. Check StateV9/java-supervisor.log.'}
 if(!$NoBrowser){
  & $java -jar $jar --pair (Join-Path $State 'browser.json')
  if($LASTEXITCODE -ne 0){Write-Warning 'Runner is ready. Use Pair dashboard shortcut.'}
 }
} catch {
 if($registered){try{& (Join-Path $PSScriptRoot 'Stop-Runner.ps1') -State $State}catch{}}
 if($stoppedLegacy){
  Remove-Item -LiteralPath $oldStop -ErrorAction SilentlyContinue
  $legacy=Join-Path $Root 'Runner'
  $legacyExe=Join-Path $legacy 'pythonw.exe'
  $legacyScript=Join-Path $legacy 'bootstrap.py'
  if((Test-Path -LiteralPath $legacyExe) -and (Test-Path -LiteralPath $legacyScript)){
   Start-Process -FilePath $legacyExe -ArgumentList ('-I -B "'+$legacyScript+'"') -WorkingDirectory $legacy -ErrorAction SilentlyContinue
  }
 }
 throw
}
