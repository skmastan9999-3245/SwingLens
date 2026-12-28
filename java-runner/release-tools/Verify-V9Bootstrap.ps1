# Run on the owner workstation after reviewing the exact CI candidate.
# Authenticode mode requires a trusted timestamped installer signature.
# Private-hash mode requires the SHA-256 obtained independently from the approved CI artifact.
# Verification is read-only; publishing is a separate explicit operation.
param(
 [Parameter(Mandatory=$true)][string]$JavaExe,
 [Parameter(Mandatory=$true)][string]$TrustedVerifierJar,
 [Parameter(Mandatory=$true)][string]$Candidate,
 [Parameter(Mandatory=$true)][string]$PinnedPublicKey,
 [Parameter(Mandatory=$true)][string]$ExpectedCommit,
 [string]$PublisherThumbprint,
 [ValidateSet('authenticode','private-hash')][string]$TrustMode='authenticode',
 [string]$ExpectedInstallerSha256
)
$ErrorActionPreference='Stop'
$metadata=Get-Content -LiteralPath (Join-Path $Candidate 'release-candidate.json') -Raw|ConvertFrom-Json
if($metadata.version -ne '9.0.0' -or $ExpectedCommit -notmatch '^[a-f0-9]{40}$' -or $metadata.commit -ne $ExpectedCommit){throw 'Wrong release candidate commit/version'}
$worker=Join-Path $Candidate 'signed-release\java-v9-worker.jar'
$installer=Join-Path $Candidate 'windows\Output\SwingLensJavaSetup.exe'
if($TrustMode -eq 'private-hash' -and $ExpectedInstallerSha256 -ne $metadata.installerUnsignedSha256){throw 'Approved SHA-256 differs from CI candidate metadata'}
& (Join-Path $PSScriptRoot 'Assert-V9InstallerTrust.ps1') -Installer $installer -TrustMode $TrustMode -PublisherThumbprint $PublisherThumbprint -ExpectedInstallerSha256 $ExpectedInstallerSha256
if((Get-FileHash -LiteralPath $worker -Algorithm SHA256).Hash.ToLowerInvariant() -ne $metadata.workerSha256){throw 'Worker digest differs from CI candidate'}
if((Get-FileHash -LiteralPath $PinnedPublicKey -Algorithm SHA256).Hash -ne (Get-FileHash -LiteralPath (Join-Path $Candidate 'release-v9.pub') -Algorithm SHA256).Hash){throw 'Candidate trust key differs'}
# Use a separately trusted, CI-verified verifier, never the unverified candidate.
& $JavaExe -jar $TrustedVerifierJar --verify-release (Join-Path $Candidate 'signed-release') $PinnedPublicKey 9.0.0
if($LASTEXITCODE -ne 0){throw 'Signed worker validation failed'}
Write-Host 'Bootstrap checks passed. Release owner must still complete Windows/FYERS smoke tests before publication.'
Get-FileHash -LiteralPath $installer -Algorithm SHA256
