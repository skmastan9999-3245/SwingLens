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
Source: "*.ps1"; DestDir: "{app}\windows"; Flags: ignoreversion
Source: "..\release-v9.pub"; DestDir: "{app}"; Flags: skipifsourcedoesntexist
[Icons]
Name: "{userprograms}\SwingLens V9 - Pair dashboard"; Filename: "{app}\runtime\bin\javaw.exe"; Parameters: "-jar ""{app}\app\runner-9.0.0-SNAPSHOT.jar"" --pair ""{localappdata}\SwingLens\StateV9\browser.json"""
Name: "{userprograms}\SwingLens V9 - FYERS credentials"; Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -File ""{app}\windows\Save-FyersCredentials.ps1"""
Name: "{userprograms}\SwingLens V9 - Update access"; Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -File ""{app}\windows\Save-ReleaseAccess.ps1"""
[Run]
Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\windows\Install-Runner.ps1"""; Flags: runhidden waituntilterminated
[UninstallRun]
Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\windows\Stop-Runner.ps1"""; Flags: runhidden waituntilterminated skipifdoesntexist
