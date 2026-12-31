"""One-click launch and background worker maintenance. All times in IST."""
import os
import subprocess
from pathlib import Path
def progress_window(log):
    """PowerShell is a read-only progress console. It never evaluates downloaded text."""
    if os.name!='nt':return
    shell=Path(os.environ['SystemRoot'])/'System32'/'WindowsPowerShell'/'v1.0'/'powershell.exe'
    env={k:v for k,v in os.environ.items() if k.upper() in {
        'SYSTEMROOT','WINDIR','PATH','TEMP','TMP','USERPROFILE','APPDATA','LOCALAPPDATA',
        'SYSTEMDRIVE','PROGRAMFILES','PROGRAMFILES(X86)','COMMONPROGRAMFILES','COMSPEC'}}
    env.update(SWING_PROGRESS=str(log),SWING_PARENT=str(os.getpid()))
    code="""$Host.UI.RawUI.WindowTitle='SwingLens | Runner updates'
Write-Host 'SwingLens   /   Verified updates' -ForegroundColor Cyan
Write-Host 'This window closes after setup. The runner keeps working.'
$i=0
while (Get-Process -Id ([int]$env:SWING_PARENT) -ErrorAction SilentlyContinue) {
  $lines=@(Get-Content -LiteralPath $env:SWING_PROGRESS -Encoding UTF8 -ErrorAction SilentlyContinue)
  while ($i -lt $lines.Count) {
    $line=$lines[$i]
    $i++
    if ($line -eq '[DONE]') { Start-Sleep -Seconds 3; exit }
    Write-Host $line
  }
  Start-Sleep -Milliseconds 400
}"""
    subprocess.Popen([str(shell),'-NoLogo','-NoProfile','-NonInteractive','-Command',code],
                     creationflags=subprocess.CREATE_NEW_CONSOLE,env=env)


def approved_update(updater,current,candidate,report,prepare,stop,launch,notify):
    # Called only after the user accepts this exact version.
    if updater.download(candidate)!=candidate:
        raise ValueError("Unexpected release")
    prepare(candidate)
    state=report()
    if not state or state.get("version")!=current or state.get("maintenanceBusy",False):
        notify("Update paused. Click Check updates when login or notification delivery finishes.")
        return 'busy'
    updater.trial(current,candidate)
    stop()
    try:
        launch(candidate)
        updater.confirm(candidate,candidate)
    except Exception:
        stop()
        launch(current)
        updater.confirm(current,candidate)
        notify("Update failed. Restored verified "+current+".")
        return 'restored'
    notify("Updated to "+candidate+". Dashboard reconnecting.")
    return 'updated'
