"""One-click launch and background worker maintenance. All times in IST."""
import os, time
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
    code="""$Host.UI.RawUI.WindowTitle='SwingLens | Windows runner'
Write-Host 'SwingLens   /   Windows runner' -ForegroundColor Cyan
Write-Host 'This window closes after setup. The runner keeps working.'
$i=0
while ($true) {
  $lines=@(Get-Content -LiteralPath $env:SWING_PROGRESS -Encoding UTF8 -ErrorAction SilentlyContinue)
  while ($i -lt $lines.Count) {
    $line=$lines[$i]
    $i++
    if ($line -eq '[DONE]') { Start-Sleep -Seconds 4; exit }
    if ($line -eq '[ERROR]') { Start-Sleep -Seconds 25; exit }
    Write-Host $line
  }
  if (!(Get-Process -Id ([int]$env:SWING_PARENT) -ErrorAction SilentlyContinue)) { break }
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
        notify("Update paused during login or notification delivery.")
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

def connect_dashboard(status, launch, pause=time.sleep):
    """Give a previously paired dashboard a chance to resume its own stream."""
    for _ in range(10):
        if (status() or {}).get("dashboardActive"):
            return "Reconnected to the open SwingLens dashboard."
        pause(.4)
    launch()
    return "Opening the paired SwingLens dashboard."

def release_status(current, floor):
    if current != floor:
        return f"Running {current} after rollback. Version {floor} did not finish startup. See runner.log."
    return f"Running verified {current}. Up to date."


def claim_launcher(acquire, installing, ready, stop, pause=time.sleep, attempts=120):
    # Only an explicit installer handoff may ask the paired worker to exit.
    requested=False
    for attempt in range(attempts+1):
        try:
            acquire()
            return True
        except OSError:
            if not installing or attempt==attempts:return False
        if not requested and attempt%4==0 and ready():
            stop()
            requested=True
        pause(.5)

def compatible_runtime(root,digest,validate):
    """Reuse a working private Windows venv, including pre-cache version folders."""
    if not root.is_dir():return None
    for folder in sorted(root.iterdir(),key=lambda p:p.name,reverse=True):
        try:
            if folder.is_symlink() or getattr(folder,'is_junction',lambda:False)():continue
            python=folder/'Scripts'/'python.exe'
            if not python.is_file() or not (folder/'pyvenv.cfg').is_file():continue
            if (folder/'requirements.sha256').read_text().strip()!=digest:continue
            if validate(python):return python
        except (OSError,ValueError,subprocess.SubprocessError):continue
    return None
