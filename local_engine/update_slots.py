"""Local release slot primitives. Caller must hold exclusive supervisor lock.
Only activate a fully verified and staged release; never stage user data here.
"""
import json
import os
import tempfile
from pathlib import Path
from release_verify import version_tuple

def _slot(root, version):
    version_tuple(version)
    root=Path(root).resolve()
    path=root/"releases"/version
    if path.resolve()!=path or not (path/"managed_runner.py").is_file():
        raise ValueError("Invalid or incomplete release slot")
    return path

def _write(root, state):
    root=Path(root)
    root.mkdir(parents=True,exist_ok=True)
    fd,name=tempfile.mkstemp(prefix="active-",dir=root)
    try:
        with os.fdopen(fd,"w",encoding="utf-8") as f:
            json.dump(state,f)
            f.flush()
            os.fsync(f.fileno())
        os.replace(name,root/"active.json")
    finally:
        if os.path.exists(name):
            os.unlink(name)

def read_state(root):
    return json.loads((Path(root)/"active.json").read_text(encoding="utf-8"))

def activate(root, verified_version):
    _slot(root,verified_version)
    state=read_state(root)
    if state.get("pending"):
        raise RuntimeError("Resolve pending release first")
    current=state["current"]
    _slot(root,current)
    if version_tuple(verified_version)<=version_tuple(current):
        raise ValueError("Not a newer release")
    _write(root,dict(current=verified_version,previous=current,pending=True))

def confirm_healthy(root, running_version):
    state=read_state(root)
    if state["current"]!=running_version or not state.get("pending"):
        raise ValueError("Unexpected running release")
    _write(root,dict(current=running_version,previous=state["previous"],pending=False))

def rollback(root):
    state=read_state(root)
    if not state.get("pending"):
        raise RuntimeError("No pending release")
    previous=state["previous"]
    _slot(root,previous)
    _write(root,dict(current=previous,previous=None,pending=False))
    return previous
