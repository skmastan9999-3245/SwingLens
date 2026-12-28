[Setup]
AppId=SwingLens.JavaV9
AppName=SwingLens Java Runner V9
AppVersion=9.0.0
DefaultDirName={localappdata}\SwingLens\JavaV9
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
DisableProgramGroupPage=yes
OutputBaseFilename=SwingLensJavaSetup
Compression=lzma2/fast
SolidCompression=yes
CloseApplications=yes
RestartApplications=no
[Files]
Source: "..\dist\SwingLensV9\*"; DestDir: "{app}"; Flags: recursesubdirs createallsubdirs ignoreversion
Source: "Install-Runner.ps1"; DestDir: "{app}\windows"; Flags: ignoreversion
Source: "Migrate-Credentials.ps1"; DestDir: "{app}\windows"; Flags: ignoreversion
Source: "Save-ResearchFeed.ps1"; DestDir: "{app}\windows"; Flags: ignoreversion
Source: "Save-FyersCredentials.ps1"; DestDir: "{app}\windows"; Flags: ignoreversion
Source: "Save-ReleaseAccess.ps1"; DestDir: "{app}\windows"; Flags: ignoreversion
Source: "Runner-Diagnostics.ps1"; DestDir: "{app}\windows"; Flags: ignoreversion
Source: "Pair-Runner.ps1"; DestDir: "{app}\windows"; Flags: ignoreversion
Source: "Stop-Runner.ps1"; DestDir: "{app}\windows"; Flags: ignoreversion
Source: "..\release-v9.pub"; DestDir: "{app}"; Flags: skipifsourcedoesntexist
[Icons]
Name: "{userprograms}\SwingLens V9 - Pair dashboard"; Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\windows\Pair-Runner.ps1"""
Name: "{userprograms}\SwingLens V9 - FYERS credentials"; Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\windows\Save-FyersCredentials.ps1"""
Name: "{userprograms}\SwingLens V9 - Update access"; Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\windows\Save-ReleaseAccess.ps1"""
Name: "{userprograms}\SwingLens V9 - Research feed"; Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\windows\Save-ResearchFeed.ps1"""
Name: "{userprograms}\SwingLens V9 - Diagnostics"; Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\windows\Runner-Diagnostics.ps1"""
[UninstallRun]
Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\windows\Stop-Runner.ps1"""; Flags: runhidden waituntilterminated skipifdoesntexist


[Code]
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Code: Integer;
begin
  Result := '';
  if FileExists(ExpandConstant('{app}\windows\Stop-Runner.ps1')) then
    if not Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'),
      '-NoProfile -ExecutionPolicy Bypass -File "' + ExpandConstant('{app}\windows\Stop-Runner.ps1') + '"',
      ExpandConstant('{app}'), SW_HIDE, ewWaitUntilTerminated, Code) or (Code <> 0) then
      Result := 'Unable to stop the existing V9 task. Resolve the running worker before installing.';
end;
procedure CurStepChanged(CurStep: TSetupStep);
var
  Code: Integer;
  Args: String;
begin
  if CurStep = ssPostInstall then
  begin
    Args := '-NoProfile -ExecutionPolicy Bypass -File "' + ExpandConstant('{app}\windows\Install-Runner.ps1') + '"';
    if WizardSilent then Args := Args + ' -NoBrowser';
    if not Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'), Args,
      ExpandConstant('{app}'), SW_HIDE, ewWaitUntilTerminated, Code) or (Code <> 0) then
      RaiseException('SwingLens V9 installation health check failed. Existing data was retained; see StateV9/java-supervisor.log.');
  end;
end;
