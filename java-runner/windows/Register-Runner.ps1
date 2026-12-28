param(
 [Parameter(Mandatory=$true)][string]$JavaExe,
 [Parameter(Mandatory=$true)][string]$Jar,
 [Parameter(Mandatory=$true)][string]$Database,
 [Parameter(Mandatory=$true)][string]$Symbols,
 [Parameter(Mandatory=$true)][string]$State,
 [ValidateRange(60,86400)][int]$Interval=60
)
$ErrorActionPreference='Stop'
foreach($p in @($JavaExe,$Jar,$Database,$Symbols)){if(!(Test-Path -LiteralPath $p -PathType Leaf)){throw "Required file missing: $p"}}
$JavaExe=(Resolve-Path -LiteralPath $JavaExe).Path
$Jar=(Resolve-Path -LiteralPath $Jar).Path
$Database=(Resolve-Path -LiteralPath $Database).Path
$Symbols=(Resolve-Path -LiteralPath $Symbols).Path
$State=[IO.Path]::GetFullPath($State)
$pair=Join-Path $State 'browser.json'
$report=Join-Path $State 'scan-report.json'
if(!(Test-Path -LiteralPath $pair -PathType Leaf)){throw 'Pair browser before registering startup.'}
if(Get-NetTCPConnection -LocalPort 48631 -State Listen -ErrorAction SilentlyContinue){throw 'Stop existing SwingLens runner before migration.'}
function Q([string]$s){if($s.Contains('"') -or $s.EndsWith('\')){throw 'Unsupported path'};return '"'+$s+'"'}
$argsLine="-jar $(Q $Jar) --serve $(Q $Database) $(Q $Symbols) $(Q $report) $(Q $pair) $Interval"
$user=[Security.Principal.WindowsIdentity]::GetCurrent().Name
$action=New-ScheduledTaskAction -Execute $JavaExe -Argument $argsLine
$trigger=New-ScheduledTaskTrigger -AtLogOn -User $user
$principal=New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
$settings=New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName 'SwingLens Java V9' -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
Start-ScheduledTask -TaskName 'SwingLens Java V9'
Write-Host 'Startup registered; verify scan report and browser connection.'
