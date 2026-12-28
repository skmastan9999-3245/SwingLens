# Start/recover the installed V9 task and open its dashboard pairing link.
param([string]$App=(Split-Path -Parent $PSScriptRoot),[string]$State=(Join-Path $env:LOCALAPPDATA 'SwingLens\StateV9'))
$ErrorActionPreference='Stop'
try {
 $task=Get-ScheduledTask -TaskName 'SwingLens Java V9' -ErrorAction SilentlyContinue
 if(!$task){throw 'V9 startup task is missing. Reinstall SwingLensJavaSetup.exe.'}
 $file=Join-Path $State 'browser.json'
 if(!(Test-Path -LiteralPath $file)){throw 'V9 pairing is missing. Repair using SwingLensJavaSetup.exe.'}
 Remove-Item -LiteralPath (Join-Path $State 'stop') -ErrorAction SilentlyContinue
 if($task.State -ne 'Running'){Start-ScheduledTask -TaskName 'SwingLens Java V9'}
 $pair=(Get-Content -LiteralPath $file -Raw|ConvertFrom-Json).key
 $headers=@{Origin='https://swinglens-two.vercel.app';'X-SwingLens'=$pair}
 $ok=$false
 for($i=0;$i -lt 60;$i++){
  try{
   $health=Invoke-RestMethod -Uri 'http://127.0.0.1:48639/v1' -Method Post -ContentType 'application/json' -Headers $headers -Body '{"action":"status"}' -TimeoutSec 2
   if($health.protocol -eq 9){$ok=$true;break}
  }catch{}
  Start-Sleep -Seconds 1
 }
 if(!$ok){throw 'V9 did not become ready. Check StateV9/java-supervisor.log.'}
 # Browser opens on the exact production origin; token stays in URL fragment.
 & (Join-Path $App 'runtime\bin\java.exe') -jar (Join-Path $App 'app\runner-9.0.0-SNAPSHOT.jar') --pair $file
 if($LASTEXITCODE -ne 0){throw 'Dashboard could not be opened.'}
} catch {
 Write-Host $_.Exception.Message -ForegroundColor Red
 Read-Host 'Press Enter to close'
 exit 1
}
