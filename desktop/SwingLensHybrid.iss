[Setup]
AppId=SwingLens.HybridV3
AppName=SwingLens Hybrid V3
AppVersion={#GetEnv("SWING_VERSION")}
DefaultDirName={localappdata}\Programs\SwingLensHybrid
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
DisableProgramGroupPage=yes
DisableWelcomePage=yes
DisableDirPage=yes
DisableReadyPage=yes
DisableFinishedPage=yes
RestartApplications=no
OutputDir=dist
OutputBaseFilename=SwingLensHybridSetup
Compression=lzma2/fast
SolidCompression=yes
CloseApplications=no
[Files]
Source: "dist\SwingLensLauncher.exe"; DestDir: "{app}\{code:InstallSlot}"; Flags: ignoreversion
Source: "dist\bootstrap\*"; DestDir: "{app}\{code:InstallSlot}\bootstrap"; Flags: ignoreversion recursesubdirs createallsubdirs
[Icons]
Name: "{userprograms}\SwingLens Hybrid"; Filename: "{app}\{code:InstallSlot}\SwingLensLauncher.exe"
Name: "{userdesktop}\SwingLens Hybrid"; Filename: "{app}\{code:InstallSlot}\SwingLensLauncher.exe"
[Registry]
Root: HKCU; Subkey: "Software\Classes\swinglens-hybrid"; ValueType: string; ValueData: "URL:SwingLens Hybrid"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\swinglens-hybrid"; ValueType: string; ValueName: "URL Protocol"; ValueData: ""
Root: HKCU; Subkey: "Software\Classes\swinglens-hybrid\shell\open\command"; ValueType: string; ValueData: """{app}\{code:InstallSlot}\SwingLensLauncher.exe"" ""%1"""
[Run]
Filename: "{app}\{code:InstallSlot}\SwingLensLauncher.exe"; Parameters: "--installed"; Flags: nowait; Check: not IsRepairTest

[Code]
var
  Slot: String;

function InstallSlot(Param: String): String;
var
  N: Integer;
begin
  if Slot = '' then
  begin
    N := 0;
    repeat
      N := N + 1;
      Slot := 'versions\{#GetEnv("SWING_VERSION")}-' + IntToStr(N);
    until not DirExists(ExpandConstant('{app}\') + Slot);
  end;
  Result := Slot;
end;

function IsRepairTest: Boolean;
begin
  Result := ExpandConstant('{param:NOLAUNCH|0}') = '1';
end;
