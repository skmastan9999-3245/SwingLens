# Locally authorized normalized feed configuration. Credentials are current-user DPAPI only.
param([string]$State=(Join-Path $env:LOCALAPPDATA 'SwingLens\StateV9'))
$ErrorActionPreference='Stop'
$provider=(Read-Host 'Authorized provider label (not a token or URL)').Trim()
if(!$provider -or $provider.Length -gt 100){throw 'Provider label required'}
$endpoint=(Read-Host 'Normalized HTTPS feed URL (no query or credentials)').Trim()
$uri=$null
if(![Uri]::TryCreate($endpoint,[UriKind]::Absolute,[ref]$uri) -or $uri.Scheme -ne 'https' -or $uri.UserInfo -or $uri.Query -or $uri.Fragment -or $uri.Port -ne 443){throw 'Use an absolute HTTPS URL with no credentials or query'}
$endpoint=$uri.AbsoluteUri
$token=Read-Host 'Optional authorized bearer token (Enter if none)' -AsSecureString
$null=New-Item -ItemType Directory -Path $State -Force
$config=Join-Path $State 'research-feed.json'
$secret=Join-Path $State 'research-feed.dpapi'
function SaveAtomic([string]$target,[string]$content){
 $temp=Join-Path $State ([Guid]::NewGuid().ToString()+'.tmp')
 try{
  [IO.File]::WriteAllText($temp,$content,[Text.UTF8Encoding]::new($false))
  if([IO.File]::Exists($target)){[IO.File]::Replace($temp,$target,$null)}else{[IO.File]::Move($temp,$target)}
 }finally{Remove-Item -LiteralPath $temp -Force -ErrorAction SilentlyContinue}
}
$authenticated=$token.Length -gt 0
$ptr=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($token)
try{
 if($authenticated){
  $payload=@{clientId=$endpoint;accessToken=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)} | ConvertTo-Json -Compress
  SaveAtomic $secret (ConvertTo-SecureString $payload -AsPlainText -Force | ConvertFrom-SecureString)
 }
 SaveAtomic $config (@{provider=$provider;endpoint=$endpoint;authenticated=$authenticated} | ConvertTo-Json -Compress)
 if(!$authenticated){Remove-Item -LiteralPath $secret -Force -ErrorAction SilentlyContinue}
 Write-Host 'Research feed configured. The runner refreshes automatically; no broker history is modified.'
}catch{Write-Host 'Research feed setup failed. Verify the local configuration.' -ForegroundColor Red;throw}
finally{
 [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
 $token.Dispose()
 Remove-Variable payload -ErrorAction SilentlyContinue
}
Read-Host 'Press Enter to close'
