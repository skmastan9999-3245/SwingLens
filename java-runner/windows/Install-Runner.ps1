param([string]$App=(Split-Path -Parent $PSScriptRoot),
 [string]$Root=(Join-Path $env:LOCALAPPDATA 'SwingLens'),
 [string]$V7=(Join-Path $env:USERPROFILE 'Lense'),
 [switch]$TestOnly)
$ErrorActionPreference='Stop'
$State=Join-Path $Root 'StateV9'
$oldState=Join-Path $Root 'State'
$java=Join-Path $App 'runtime\bin\java.exe'
$javaw=Join-Path $App 'runtime\bin\javaw.exe'
$jar=Join-Path $App 'app\runner-9.0.0-SNAPSHOT.jar'
$pub=Join-Path $App 'release-v9.pub'
foreach($p in @($java,$javaw,$jar)){if(!(Test-Path -LiteralPath $p -PathType Leaf)){throw 'Incomplete Java package'}}
if(!$TestOnly){
 # V8's documented stop marker prevents its startup shortcut from restarting it.
 if(Test-Path -LiteralPath $oldState){New-Item -ItemType File -Path (Join-Path $oldState 'stop') -Force|Out-Null}
 $task=Get-ScheduledTask -TaskName 'SwingLens Java V9' -ErrorAction SilentlyContinue
 if($task){Stop-ScheduledTask -TaskName 'SwingLens Java V9' -ErrorAction SilentlyContinue}
 for($i=0;$i -lt 60;$i++){
  if(!(Get-NetTCPConnection -LocalPort 48631 -State Listen -ErrorAction SilentlyContinue)){break}
  Start-Sleep -Seconds 1
 }
 if(Get-NetTCPConnection -LocalPort 48631 -State Listen -ErrorAction SilentlyContinue){throw 'Port 48631 still in use. Close the previous runner and retry.'}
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
Start-ScheduledTask -TaskName 'SwingLens Java V9'
& $java -jar $jar --pair (Join-Path $State 'browser.json')
if($LASTEXITCODE -ne 0){throw 'Browser pairing failed; use Pair dashboard shortcut'}
