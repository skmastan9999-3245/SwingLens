# Safe current-user diagnostic; output excludes tokens, credentials, full paths,
# raw logs, broker account information, and pairing URI.
param([string]$State=(Join-Path $env:LOCALAPPDATA 'SwingLens\StateV9'),[string]$Output=(Join-Path $State 'diagnostics-redacted.json'),[switch]$NoOpen)
$ErrorActionPreference='Stop'
$task=Get-ScheduledTask -TaskName 'SwingLens Java V9' -ErrorAction SilentlyContinue
$v9=Get-NetTCPConnection -LocalPort 48639 -State Listen -ErrorAction SilentlyContinue
$v8=Get-NetTCPConnection -LocalPort 48631 -State Listen -ErrorAction SilentlyContinue
$data=[ordered]@{checkedAt=[DateTimeOffset]::Now.ToString('o');task=if($task){[string]$task.State}else{'missing'};v9PortListening=[bool]$v9;legacyPortListening=[bool]$v8;bridge='not connected';pairingFile=[bool](Test-Path -LiteralPath (Join-Path $State 'browser.json'));broker='not verified';productionUpdateKey=[bool](Test-Path -LiteralPath (Join-Path $State 'update-enabled'))}
try{
 $pair=(Get-Content -LiteralPath (Join-Path $State 'browser.json') -Raw|ConvertFrom-Json).key
 if($pair -notmatch '^[a-f0-9]{64}$'){throw 'Invalid pairing file'}
 $health=Invoke-RestMethod -Uri 'http://127.0.0.1:48639/v1' -Method Post -ContentType 'application/json' -Headers @{Origin='https://swinglens-two.vercel.app';'X-SwingLens'=$pair} -Body '{"action":"status"}' -TimeoutSec 5
 if($health.protocol -ne 9){throw 'Protocol mismatch'}
 $data.bridge='authenticated V9';$data.version=[string]$health.version;$data.broker=[string]$health.broker;$data.scanner=[string]$health.scanner;$data.heartbeat=[string]$health.heartbeat
 $data.cachedSymbols=$health.symbols;$data.candles=$health.candles;$data.universeTotal=$health.total;$data.universeSource=[string]$health.universeSource;$data.updatesEnabled=[bool]$health.updatesEnabled
}catch{$data.bridge='unavailable or pairing mismatch'}
$null=New-Item -ItemType Directory -Path (Split-Path -Parent $Output) -Force
$data|ConvertTo-Json -Depth 4|Set-Content -LiteralPath $Output -Encoding UTF8
if(!$NoOpen){Start-Process notepad.exe -ArgumentList ('"'+$Output+'"')}
