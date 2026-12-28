$ErrorActionPreference='Stop'
$runner=(Resolve-Path 'java-runner/dist/SwingLensV9').Path
$java=Join-Path $runner 'runtime\bin\java.exe'
$jar=Join-Path $runner 'app\runner-9.0.0-SNAPSHOT.jar'
$root=Join-Path $env:RUNNER_TEMP ('swinglens-v9-'+[Guid]::NewGuid())
$v7=Join-Path $root 'Legacy'
$state=Join-Path $root 'StateV9'
New-Item -ItemType Directory -Path $v7 -Force|Out-Null
[IO.File]::WriteAllText((Join-Path $v7 'nse_symbols.txt'),"NSE:TEST-EQ")
$proc=$null
try{
 & $java -jar $jar --self-test
 if($LASTEXITCODE -ne 0){throw 'Packaged runtime self-test failed'}
 & 'java-runner/windows/Install-Runner.ps1' -App $runner -Root $root -V7 $v7 -TestOnly
 & $java -jar $jar --fixture-update-prepare $state $jar
 if($LASTEXITCODE -ne 0){throw 'Rollback fixture generation failed'}
 $pub=Join-Path $state 'test-public.der'
 & $java -jar $jar --verify-release (Join-Path $state 'fixture-feed') $pub 9.2.0
 if($LASTEXITCODE -ne 0){throw 'Signed update fixture failed verification'}
 $argsLine="-jar `"$jar`" --fixture-supervise `"$state`" `"$jar`" `"$pub`""
 $proc=Start-Process -FilePath $java -ArgumentList $argsLine -PassThru -WindowStyle Hidden
 $token=(Get-Content (Join-Path $state 'browser.json') -Raw|ConvertFrom-Json).key
 $headers=@{Origin='https://swinglens-two.vercel.app';'X-SwingLens'=$token}
 function Call-Runner($action){Invoke-RestMethod -Uri 'http://127.0.0.1:48639/v1' -Method Post -ContentType 'application/json' -Headers $headers -Body (@{action=$action}|ConvertTo-Json -Compress) -TimeoutSec 3}
 $ready=$null
 for($i=0;$i -lt 60;$i++){
  if($proc.HasExited){throw 'Supervisor exited before ready'}
  try{$ready=Call-Runner 'status'}catch{}
  $confirmed=Join-Path $state 'worker-confirmed.json'
  if($ready -and $ready.version -eq '9.0.0' -and (Test-Path -LiteralPath $confirmed)){break}
  Start-Sleep -Seconds 1
 }
 if(!$ready -or $ready.version -ne '9.0.0' -or !(Test-Path -LiteralPath $confirmed)){throw 'Worker not confirmed after rollback'}
 $journal=Get-Content (Join-Path $state 'java-active.json') -Raw|ConvertFrom-Json
 if($journal.current -ne '9.0.0' -or $journal.floor -ne '9.1.0'){throw 'Rollback journal incorrect'}
 Call-Runner 'pause'|Out-Null
 if(!(Call-Runner 'status').paused){throw 'Pause not reflected'}
 Call-Runner 'resume'|Out-Null
 if((Call-Runner 'status').paused){throw 'Resume not reflected'}
 # Force a worker exit and assert the supervisor relaunches it.
 $mark=Get-ChildItem -LiteralPath $state -Filter 'ready-*'|Select-Object -First 1
 if(!$mark){throw 'Readiness marker missing'}
 $workerPid=[int]((Get-Content -LiteralPath $mark.FullName -Raw).Split(' ')[0])
 Stop-Process -Id $workerPid -Force
 $restarted=$false
 for($i=0;$i -lt 90;$i++){
  if($proc.HasExited){throw "Supervisor exited after worker crash: $($proc.ExitCode)"}
  Start-Sleep -Seconds 1
  try{
   $newMark=Get-ChildItem -LiteralPath $state -Filter 'ready-*' | Where-Object Name -ne $mark.Name | Select-Object -First 1
   if($newMark -and (Test-Path -LiteralPath $confirmed) -and (Call-Runner 'status').version -eq '9.0.0'){
    $newPid=(Get-Content -LiteralPath $confirmed -Raw|ConvertFrom-Json).pid
    if($newPid -ne $workerPid){$restarted=$true;break}
   }
  }catch{}
 }
 if(!$restarted){throw 'Crash recovery failed'}
 # Simulate a newly published signed worker via the same feed parsing, verification,
 # anti-replay journal, worker switch and readiness path (no real credentials).
 New-Item -ItemType File -Path (Join-Path $state 'fixture-feed-ready') -Force|Out-Null
 Call-Runner 'check'|Out-Null
 $updated=$false
 for($i=0;$i -lt 90;$i++){
  if($proc.HasExited){throw 'Supervisor exited during signed activation'}
  try{
   $journal=Get-Content -LiteralPath (Join-Path $state 'java-active.json') -Raw|ConvertFrom-Json
   if($journal.current -eq '9.2.0' -and $journal.floor -eq '9.2.0' -and (Call-Runner 'status').version -eq '9.2.0'){$updated=$true;break}
  }catch{}
  Start-Sleep -Seconds 1
 }
 if(!$updated){throw 'Valid signed update did not activate'}
 $updatedPid=(Get-Content -LiteralPath $confirmed -Raw|ConvertFrom-Json).pid
 Call-Runner 'check'|Out-Null
 Start-Sleep -Seconds 3
 if((Get-Content -LiteralPath $confirmed -Raw|ConvertFrom-Json).pid -ne $updatedPid){throw 'Replayed release restarted the worker'}
 Write-Host 'Signed new worker activation and anti-replay passed'
 Write-Host 'Packaged Java runtime, cache migration, rollback, authenticated bridge controls and worker crash recovery passed'
}catch{
 foreach($name in @('java-supervisor.log','java-worker-startup.log','updates.json','java-active.json')){
  $file=Join-Path $state $name
  if(Test-Path -LiteralPath $file){Write-Host $name;Get-Content -LiteralPath $file -Tail 30}
 }
 throw
}finally{
 if($proc){
  New-Item -ItemType File -Path (Join-Path $state 'stop') -Force|Out-Null
  if(!$proc.WaitForExit(20000)){Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue}
 }
 Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction SilentlyContinue
}
