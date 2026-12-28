# Uses the actual unsigned Windows CI installer. Does not publish or use production credentials.
param([string]$Installer='java-runner/windows/Output/SwingLensJavaSetup.exe')
$ErrorActionPreference='Stop'
$verify=Join-Path $PSScriptRoot 'Assert-V9InstallerTrust.ps1'
$approved=(Get-FileHash -LiteralPath $Installer -Algorithm SHA256).Hash
function Expect-Rejection([scriptblock]$Action,[string]$Message){
 try { & $Action } catch {
  if($_.Exception.Message -notlike "*$Message*"){throw}
  return
 }
 throw "Expected rejection: $Message"
}
& $verify -Installer $Installer -TrustMode private-hash -ExpectedInstallerSha256 $approved.ToLowerInvariant()
Expect-Rejection { & $verify -Installer $Installer -TrustMode private-hash } 'independently approved installer SHA-256'
Expect-Rejection { & $verify -Installer $Installer -TrustMode private-hash -ExpectedInstallerSha256 ('0'*64) } 'SHA-256 mismatch'
Expect-Rejection { & $verify -Installer $Installer -TrustMode private-hash -ExpectedInstallerSha256 $approved -PublisherThumbprint ('A'*40) } 'conflicts with configured Windows publisher'
Expect-Rejection { & $verify -Installer $Installer -ExpectedInstallerSha256 $approved } 'publisher thumbprint required'
Expect-Rejection { & $verify -Installer $Installer -TrustMode authenticode -PublisherThumbprint ('A'*40) -ExpectedInstallerSha256 $approved } 'Authenticode signature required'
$temp=Join-Path ([IO.Path]::GetTempPath()) ("v9-tampered-"+[guid]::NewGuid()+'.exe')
try{
 Copy-Item -LiteralPath $Installer -Destination $temp
 $stream=[IO.File]::Open($temp,[IO.FileMode]::Append)
 try{$stream.WriteByte(0x42)}finally{$stream.Dispose()}
 Expect-Rejection { & $verify -Installer $temp -TrustMode private-hash -ExpectedInstallerSha256 $approved } 'SHA-256 mismatch'
}finally{Remove-Item -LiteralPath $temp -Force -ErrorAction SilentlyContinue}
Write-Host 'Private installer approved hash, tamper rejection, missing pin rejection and strict Authenticode policy passed.'
