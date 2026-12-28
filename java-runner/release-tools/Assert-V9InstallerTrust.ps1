# Read-only check. The release owner chooses an explicit policy; no fallback on failure.
param(
 [Parameter(Mandatory=$true)][string]$Installer,
 [ValidateSet('authenticode','private-hash')][string]$TrustMode='authenticode',
 [string]$PublisherThumbprint,
 [string]$ExpectedInstallerSha256
)
$ErrorActionPreference='Stop'
if(!(Test-Path -LiteralPath $Installer -PathType Leaf)){throw 'V9 bootstrap installer missing'}
if($TrustMode -eq 'private-hash'){
 # This digest must come from the independently approved CI candidate, never the
 # potentially replaced release asset or a checksum downloaded alongside it.
 if($PublisherThumbprint){throw 'Private-hash policy conflicts with configured Windows publisher'}
 if($ExpectedInstallerSha256 -notmatch '^[a-fA-F0-9]{64}$'){throw 'An independently approved installer SHA-256 is required for private-hash mode'}
 $actual=(Get-FileHash -LiteralPath $Installer -Algorithm SHA256).Hash
 if($actual -ne $ExpectedInstallerSha256){throw 'Private bootstrap installer SHA-256 mismatch'}
 Write-Host 'Private installer verified against owner-approved SHA-256; Windows publisher is not verified.'
}else{
 if($PublisherThumbprint -notmatch '^[a-fA-F0-9]{40}$'){throw 'Configured trusted Windows publisher thumbprint required'}
 $signature=Get-AuthenticodeSignature -LiteralPath $Installer
 if($signature.Status -ne 'Valid' -or !$signature.TimeStamperCertificate -or $signature.SignerCertificate.Thumbprint -ne $PublisherThumbprint){
  throw 'Trusted timestamped Windows Authenticode signature required'
 }
 Write-Host 'Trusted timestamped Windows publisher signature verified.'
}
