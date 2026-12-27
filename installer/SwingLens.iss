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
Filename: "{app}\pythonw.exe"; Parameters: "-I -B ""{app}\bootstrap.py"" --settings"; Description: "Open SwingLens Runner settings"; Flags: postinstall nowait skipifsilent
[UninstallRun]
Filename: "{app}\pythonw.exe"; Parameters: "-I -B ""{app}\bootstrap.py"" --stop"; Flags: waituntilterminated skipifdoesntexist
