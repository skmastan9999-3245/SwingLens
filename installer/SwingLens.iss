; Build with Inno Setup after staging tested runtime and engine files.
[Setup]
AppId=SwingLens.ManagedRunner
AppName=SwingLens Managed Runner
AppVersion=8.3.0
DefaultDirName={localappdata}\SwingLens\Runner
PrivilegesRequired=lowest
OutputBaseFilename=SwingLensSetup
DisableProgramGroupPage=yes
UninstallDisplayName=SwingLens Managed Runner
[Files]
Source: "stage\*"; DestDir: "{app}"; Flags: recursesubdirs createallsubdirs ignoreversion
[Icons]
Name: "{userstartup}\SwingLens Runner"; Filename: "{app}\pythonw.exe"; Parameters: """{app}\managed_runner.py"""; WorkingDir: "{app}"
Name: "{userprograms}\SwingLens Dashboard"; Filename: "https://swinglens-two.vercel.app/"
; Runtime staging, credential provisioning, singleton enforcement and
; signed update verification must be completed before distributing this installer.
