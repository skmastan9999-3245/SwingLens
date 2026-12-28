param([string]$State=(Join-Path $env:LOCALAPPDATA 'SwingLens\StateV9'))
$ErrorActionPreference='Stop'
$token=Read-Host 'Read-only GitHub Contents token for SwingLens' -AsSecureString
if(!$token.Length){throw 'Token required'}
New-Item -ItemType Directory -Force -Path $State|Out-Null
$target=Join-Path $State 'release.dpapi'
$temp=Join-Path $State ([Guid]::NewGuid().ToString()+'.tmp')
$ptr=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($token)
try{
 $payload=@{clientId='skmastan9999-3245/SwingLens';accessToken=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)}|ConvertTo-Json -Compress
 $encrypted=ConvertTo-SecureString $payload -AsPlainText -Force|ConvertFrom-SecureString
 [IO.File]::WriteAllText($temp,$encrypted)
 if([IO.File]::Exists($target)){[IO.File]::Replace($temp,$target,$null)}else{[IO.File]::Move($temp,$target)}
 New-Item -ItemType File -Force -Path (Join-Path $State 'check')|Out-Null
}finally{
 [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr);$token.Dispose()
 Remove-Item -LiteralPath $temp -Force -ErrorAction SilentlyContinue
}
