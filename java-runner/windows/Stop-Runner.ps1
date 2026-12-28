param([string]$State=(Join-Path $env:LOCALAPPDATA 'SwingLens\StateV9'))
$ErrorActionPreference='Stop'
if(Test-Path -LiteralPath $State){New-Item -ItemType File -Force -Path (Join-Path $State 'stop')|Out-Null}
for($i=0;$i -lt 20;$i++){if(!(Get-NetTCPConnection -LocalPort 48631 -State Listen -ErrorAction SilentlyContinue)){break};Start-Sleep -Seconds 1}
if(Get-ScheduledTask -TaskName 'SwingLens Java V9' -ErrorAction SilentlyContinue){
 Stop-ScheduledTask -TaskName 'SwingLens Java V9' -ErrorAction SilentlyContinue
 Unregister-ScheduledTask -TaskName 'SwingLens Java V9' -Confirm:$false
}
