param([string]$State=(Join-Path $env:LOCALAPPDATA 'SwingLens\StateV9'))
$ErrorActionPreference='Stop'
$client=Read-Host 'FYERS Client ID'
$token=Read-Host 'FYERS Access Token' -AsSecureString
if([string]::IsNullOrWhiteSpace($client) -or $token.Length -eq 0){throw 'Both credentials are required'}
$null=New-Item -ItemType Directory -Path $State -Force
$target=Join-Path $State 'fyers.dpapi'
$temp=Join-Path $State ([Guid]::NewGuid().ToString()+'.tmp')
$ptr=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($token)
try{
 $payload=@{clientId=$client;accessToken=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)} | ConvertTo-Json -Compress
 $encrypted=ConvertTo-SecureString $payload -AsPlainText -Force | ConvertFrom-SecureString
 [IO.File]::WriteAllText($temp,$encrypted)
 if([IO.File]::Exists($target)){[IO.File]::Replace($temp,$target,$null)}else{[IO.File]::Move($temp,$target)}
 Write-Host 'Encrypted FYERS credentials saved for current Windows user.'
}finally{
 [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
 $token.Dispose()
 Remove-Variable payload,encrypted -ErrorAction SilentlyContinue
 Remove-Item -LiteralPath $temp -Force -ErrorAction SilentlyContinue
}
