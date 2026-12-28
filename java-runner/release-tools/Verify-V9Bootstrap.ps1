# Run on the owner workstation after the exact candidate installer is externally
# Authenticode signed with the owner's trusted timestamped code-signing identity.
# Verification is read-only; publishing is a separate explicit operation.
param(
 [Parameter(Mandatory=$true)][string]$JavaExe,
 [Parameter(Mandatory=$true)][string]$TrustedVerifierJar,
 [Parameter(Mandatory=$true)][string]$Candidate,
 [Parameter(Mandatory=$true)][string]$PinnedPublicKey,
 [Parameter(Mandatory=$true)][string]$ExpectedCommit,
 [Parameter(Mandatory=$true)][string]$PublisherThumbprint
)
$ErrorActionPreference='Stop'
$metadata=Get-Content -LiteralPath (Join-Path $Candidate 'release-candidate.json') -Raw|ConvertFrom-Json
if($metadata.version -ne '9.0.0' -or $ExpectedCommit -notmatch '^[a-f0-9]{40}$' -or $metadata.commit -ne $ExpectedCommit){throw 'Wrong release candidate commit/version'}
$worker=Join-Path $Candidate 'signed-release\java-v9-worker.jar'
$installer=Join-Path $Candidate 'windows\Output\SwingLensJavaSetup.exe'
if(!(Test-Path -LiteralPath $installer)){throw 'Signed installer missing'}
$signature=Get-AuthenticodeSignature -LiteralPath $installer
if($signature.Status -ne 'Valid' -or !$signature.TimeStamperCertificate -or $signature.SignerCertificate.Thumbprint -ne $PublisherThumbprint){throw 'Trusted timestamped Windows Authenticode signature required'}
if((Get-FileHash -LiteralPath $worker -Algorithm SHA256).Hash.ToLowerInvariant() -ne $metadata.workerSha256){throw 'Worker digest differs from CI candidate'}
if((Get-FileHash -LiteralPath $PinnedPublicKey -Algorithm SHA256).Hash -ne (Get-FileHash -LiteralPath (Join-Path $Candidate 'release-v9.pub') -Algorithm SHA256).Hash){throw 'Candidate trust key differs'}
# Use a separately trusted, CI-verified verifier, never the unverified candidate.
& $JavaExe -jar $TrustedVerifierJar --verify-release (Join-Path $Candidate 'signed-release') $PinnedPublicKey 9.0.0
if($LASTEXITCODE -ne 0){throw 'Signed worker validation failed'}
Write-Host 'Bootstrap signature checks passed. Release owner must still complete Windows/FYERS smoke tests before publication.'
Get-FileHash -LiteralPath $installer -Algorithm SHA256
