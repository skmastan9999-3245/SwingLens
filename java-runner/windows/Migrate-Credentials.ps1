# Read only the exact SwingLens legacy entries, under the current Windows user.
param([Parameter(Mandatory=$true)][string]$V7,[Parameter(Mandatory=$true)][string]$State)
$ErrorActionPreference='Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class SwingLensVault {
 [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
 struct CREDENTIAL {
  public UInt32 Flags, Type;
  public IntPtr TargetName, Comment;
  public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
  public UInt32 CredentialBlobSize;
  public IntPtr CredentialBlob;
  public UInt32 Persist, AttributeCount;
  public IntPtr Attributes, TargetAlias, UserName;
 }
 [DllImport("Advapi32.dll", EntryPoint="CredReadW", CharSet=CharSet.Unicode, SetLastError=true)]
 static extern bool CredRead(string target, uint type, uint reserved, out IntPtr credential);
 [DllImport("Advapi32.dll")] static extern void CredFree(IntPtr credential);
 public static string Read(string target, string expectedUser) {
  IntPtr ptr;
  if (!CredRead(target,1,0,out ptr)) return null;
  try {
   var c=(CREDENTIAL)Marshal.PtrToStructure(ptr,typeof(CREDENTIAL));
   if(!String.Equals(Marshal.PtrToStringUni(c.UserName),expectedUser,StringComparison.Ordinal) ||
      c.CredentialBlobSize==0 || c.CredentialBlobSize>16384 || c.CredentialBlobSize%2!=0) return null;
   return Marshal.PtrToStringUni(c.CredentialBlob,(int)c.CredentialBlobSize/2);
  } finally { CredFree(ptr); }
 }
}
'@
function Save-Exact([string]$File,[string]$Client,[string]$Secret) {
 if([IO.File]::Exists($File) -or [string]::IsNullOrWhiteSpace($Secret)){return}
 $temp=Join-Path $State ([Guid]::NewGuid().ToString()+'.tmp')
 try {
  $payload=@{clientId=$Client;accessToken=$Secret}|ConvertTo-Json -Compress
  $encrypted=ConvertTo-SecureString $payload -AsPlainText -Force|ConvertFrom-SecureString
  [IO.File]::WriteAllText($temp,$encrypted)
  [IO.File]::Move($temp,$File)
 } finally {Remove-Item -LiteralPath $temp -Force -ErrorAction SilentlyContinue}
}
function Read-Exact([string]$Service,[string]$User){
 if([string]::IsNullOrWhiteSpace($Service) -or [string]::IsNullOrWhiteSpace($User)){return $null}
 $result=[SwingLensVault]::Read($Service,$User)
 if(!$result){$result=[SwingLensVault]::Read("$User@$Service",$User)}
 return $result
}
$release='skmastan9999-3245/SwingLens'
Save-Exact (Join-Path $State 'release.dpapi') $release (Read-Exact 'SwingLens release downloads' $release)
$prefs=Join-Path $V7 'swinglens_preferences.json'
$profile=Join-Path $V7 'swinglens_fyers_data.py'
if(Test-Path -LiteralPath $prefs -PathType Leaf){
 if(Test-Path -LiteralPath $profile -PathType Leaf){
  $client=(Get-Content -LiteralPath $prefs -Raw|ConvertFrom-Json).client
  # A literal top-level assignment only. Never import or execute old Python.
  $matchesFound=[regex]::Matches([IO.File]::ReadAllText($profile),'(?m)^SERVICE\s*=\s*["'']([^"'']{1,128})["'']\s*(?:#[^\r\n]*)?$')
  if($matchesFound.Count -eq 1 -and $client -match '^[A-Za-z0-9-]{3,64}$'){
   $service=$matchesFound[0].Groups[1].Value
   # Restrict migration to SwingLens/FYERS-labelled services; other legacy formats require manual entry.
   if($service -match '(?i)swinglens|fyers|lense'){
    Save-Exact (Join-Path $State 'fyers.dpapi') $client (Read-Exact $service $client)
   }
  }
 }
}
