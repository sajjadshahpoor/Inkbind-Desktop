; Inno Setup script for Inkbind Desktop.
; Build the exe first (desktop\build.ps1 does both steps), or run manually:
;   "C:\Users\sajja\AppData\Local\Programs\Inno Setup 6\ISCC.exe" installer\installer.iss
;
; MyAppVersion normally comes from desktop\app.py's APP_VERSION - build.ps1
; passes it in with /DMyAppVersion=x.y.z so that's the one place a release
; version has to be bumped. The literal below is only a fallback for running
; ISCC directly without build.ps1; keep it in sync manually if you do that.

#define MyAppName "Inkbind"
#ifndef MyAppVersion
  #define MyAppVersion "1.6.7"
#endif
#define MyAppPublisher "Inkbind"
#define MyAppExeName "InkbindDesktop.exe"

[Setup]
AppId={{B6C1E9C1-6B0B-4E3B-9B6C-4C6E7B6B2A11}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={autopf}\{#MyAppName}
DefaultGroupName={#MyAppName}
UninstallDisplayIcon={app}\{#MyAppExeName}
OutputDir=output
OutputBaseFilename=InkbindDesktop-Setup
SetupIconFile=..\assets\icon.ico
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
; Lets the in-app Update button (desktop/app.py's DesktopApi.install_update)
; run this installer silently while Inkbind is still running: Restart
; Manager closes the running exe (no prompt) so its file isn't locked, then
; reopens it once the new version is installed. Also applies to a normal
; manual reinstall over a running instance.
CloseApplications=yes
RestartApplications=yes

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"
Name: "associatepdf"; Description: "Add Inkbind to the ""Open with"" menu for PDF files"; GroupDescription: "File associations:"

[Files]
Source: "..\dist\InkbindDesktop.exe"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"
Name: "{group}\{cm:UninstallProgram,{#MyAppName}}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon

[Registry]
; Registers Inkbind as an app capable of opening .pdf files (per-user, no admin
; required): adds it to Explorer's right-click "Open with" list and to Windows
; Settings > Default apps. This does NOT silently take over the default PDF
; handler - the user still has to choose that themselves, same as any other
; PDF app's installer.
Root: HKCU; Subkey: "Software\Classes\Inkbind.PDF"; ValueType: string; ValueName: ""; ValueData: "Inkbind PDF Document"; Flags: uninsdeletekey; Tasks: associatepdf
Root: HKCU; Subkey: "Software\Classes\Inkbind.PDF\DefaultIcon"; ValueType: string; ValueName: ""; ValueData: "{app}\{#MyAppExeName},0"; Tasks: associatepdf
Root: HKCU; Subkey: "Software\Classes\Inkbind.PDF\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{app}\{#MyAppExeName}"" ""%1"""; Tasks: associatepdf

Root: HKCU; Subkey: "Software\Classes\Applications\{#MyAppExeName}\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{app}\{#MyAppExeName}"" ""%1"""; Tasks: associatepdf
Root: HKCU; Subkey: "Software\Classes\Applications\{#MyAppExeName}"; ValueType: string; ValueName: "FriendlyAppName"; ValueData: "Inkbind"; Tasks: associatepdf

Root: HKCU; Subkey: "Software\Classes\.pdf\OpenWithProgids"; ValueType: string; ValueName: "Inkbind.PDF"; ValueData: ""; Flags: uninsdeletevalue; Tasks: associatepdf

Root: HKCU; Subkey: "Software\RegisteredApplications"; ValueType: string; ValueName: "Inkbind"; ValueData: "Software\Inkbind\Capabilities"; Flags: uninsdeletevalue; Tasks: associatepdf
Root: HKCU; Subkey: "Software\Inkbind\Capabilities"; ValueType: string; ValueName: "ApplicationName"; ValueData: "Inkbind"; Tasks: associatepdf
Root: HKCU; Subkey: "Software\Inkbind\Capabilities"; ValueType: string; ValueName: "ApplicationDescription"; ValueData: "Merge, split, convert, compress, edit and sign PDFs, entirely offline."; Tasks: associatepdf
Root: HKCU; Subkey: "Software\Inkbind\Capabilities\FileAssociations"; ValueType: string; ValueName: ".pdf"; ValueData: "Inkbind.PDF"; Tasks: associatepdf

[Run]
; No skipifsilent: the in-app auto-updater (DesktopApi.install_update) runs
; this installer with /VERYSILENT and relies on this entry actually firing
; to reopen Inkbind afterward. It has to, now that the running app exits
; itself before handing off to this installer (see install_update's own
; comment for why) rather than counting on RestartApplications=yes's Restart
; Manager integration to relaunch whatever it closed - by install time there
; is nothing left in that Restart Manager session to restart, since the app
; is already gone.
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#MyAppName}}"; Flags: nowait postinstall

[Code]
procedure SHChangeNotify(wEventId: Longint; uFlags: Longint; dwItem1, dwItem2: Longint);
external 'SHChangeNotify@shell32.dll stdcall';

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssPostInstall then
    SHChangeNotify($08000000, $0000, 0, 0); // SHCNE_ASSOCCHANGED, SHCNF_IDLIST - tells Explorer to refresh
end;
