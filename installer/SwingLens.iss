#include "version.iss"
[Setup]
AppId=SwingLens.ManagedRunner
AppName=SwingLens Managed Runner
AppVersion={#RunnerVersion}
DefaultDirName={localappdata}\SwingLens\Runner
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
OutputBaseFilename=SwingLensSetup
DisableProgramGroupPage=yes
UninstallDisplayName=SwingLens Managed Runner
Compression=lzma2/fast
SolidCompression=yes
CloseApplications=yes
RestartApplications=no
SetupLogging=no
[Files]
Source: "stage\*"; DestDir: "{app}"; Flags: recursesubdirs createallsubdirs ignoreversion
[Icons]
Name: "{userstartup}\SwingLens Runner"; Filename: "{app}\pythonw.exe"; Parameters: "-I -B ""{app}\bootstrap.py"""; WorkingDir: "{app}"
Name: "{userprograms}\SwingLens Runner"; Filename: "{app}\pythonw.exe"; Parameters: "-I -B ""{app}\bootstrap.py"" --settings"; WorkingDir: "{app}"
[Run]
Filename: "{app}\python.exe"; Parameters: "-I -B ""{app}\bootstrap.py"" --resume"; WorkingDir: "{app}"; Flags: nowait runhidden
Filename: "{app}\pythonw.exe"; Parameters: "-I -B ""{app}\bootstrap.py"" --settings"; Description: "Open SwingLens Runner settings"; Flags: postinstall nowait skipifsilent
[UninstallRun]
Filename: "{app}\pythonw.exe"; Parameters: "-I -B ""{app}\bootstrap.py"" --stop"; Flags: waituntilterminated skipifdoesntexist

[Code]
function CreateFileW(Name: String; Access, Share, Security, Creation, Flags, Template: LongWord): LongWord;
  external 'CreateFileW@kernel32.dll stdcall';
function CloseHandle(Handle: LongWord): Boolean;
  external 'CloseHandle@kernel32.dll stdcall';
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  ResultCode: Integer;
  I: Integer;
  LockFile: String;
  F: LongWord;
begin
  Result := '';
  if FileExists(ExpandConstant('{app}\pythonw.exe')) then
  begin
    if not Exec(ExpandConstant('{app}\pythonw.exe'), '-I -B "' + ExpandConstant('{app}\bootstrap.py') + '" --stop', ExpandConstant('{app}'), SW_HIDE, ewWaitUntilTerminated, ResultCode) then
    begin
      Result := 'Unable to stop existing SwingLens Runner. Close its settings and retry.';
      exit;
    end;
    if ResultCode <> 0 then
    begin
      Result := 'Existing SwingLens Runner stop command failed.';
      exit;
    end;
    LockFile := ExpandConstant('{localappdata}\SwingLens\State\launcher.lock');
    for I := 1 to 60 do
    begin
      if not FileExists(LockFile) then exit;
      F := CreateFileW(LockFile, $C0000000, 0, 0, 3, $80, 0);
      if F <> $FFFFFFFF then
      begin
        CloseHandle(F);
        exit;
      end;
      Sleep(1000);
    end;
    Result := 'Existing SwingLens Runner has not stopped. Close its settings and retry.';
  end;
end;
