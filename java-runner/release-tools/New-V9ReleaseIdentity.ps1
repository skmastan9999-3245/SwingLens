# Release-owner workstation only. No private signing key is sent to chat or committed.
param([Parameter(Mandatory=$true)][string]$JavaExe,[Parameter(Mandatory=$true)][string]$WorkerJar,
      [string]$Output=(Join-Path $env:USERPROFILE 'SwingLens-V9-signing'))
$ErrorActionPreference='Stop'
if(Test-Path -LiteralPath $Output){throw 'Identity directory already exists; do not overwrite or rotate a production key.'}
New-Item -ItemType Directory -Path $Output|Out-Null
$sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
& icacls.exe $Output /inheritance:r /grant:r ('*'+$sid+':(OI)(CI)F')|Out-Null
if($LASTEXITCODE -ne 0){throw 'Could not secure local identity directory'}
& $JavaExe -jar $WorkerJar --generate-release-identity $Output
if($LASTEXITCODE -ne 0){throw 'Release identity generation failed'}
Write-Host 'Set the protected GitHub release environment secret from private-pkcs8.b64, and environment variable from public-x509.b64. Keep the private file securely backed up; never share it.'
