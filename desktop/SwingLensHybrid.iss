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
CloseApplications=yes
[Files]
Source: "dist\SwingLensLauncher.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "dist\bootstrap\*"; DestDir: "{app}\bootstrap"; Flags: ignoreversion recursesubdirs createallsubdirs
[Icons]
Name: "{userprograms}\SwingLens Hybrid"; Filename: "{app}\SwingLensLauncher.exe"
Name: "{userdesktop}\SwingLens Hybrid"; Filename: "{app}\SwingLensLauncher.exe"
[Registry]
Root: HKCU; Subkey: "Software\Classes\swinglens-hybrid"; ValueType: string; ValueData: "URL:SwingLens Hybrid"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\swinglens-hybrid"; ValueType: string; ValueName: "URL Protocol"; ValueData: ""
Root: HKCU; Subkey: "Software\Classes\swinglens-hybrid\shell\open\command"; ValueType: string; ValueData: """{app}\SwingLensLauncher.exe"" ""%1"""
[Run]
Filename: "{app}\SwingLensLauncher.exe"; Flags: nowait
