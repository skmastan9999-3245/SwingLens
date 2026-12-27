"""Derive the same monotonically increasing version in both clean Actions jobs."""
import os
from pathlib import Path
import re


def version(base, build):
    if not re.fullmatch(r"(?:0|[1-9][0-9]{0,5})(?:\.(?:0|[1-9][0-9]{0,5})){2}", base):
        raise ValueError("Invalid base version")
    prefix, patch = base.rsplit(".", 1)
    if not 0 < build <= 999999 - int(patch):
        raise ValueError("Invalid workflow run number")
    return f"{prefix}.{int(patch)+build}"


if __name__ == "__main__":
    path = Path(__file__).with_name("VERSION")
    release = version(path.read_text().strip(), int(os.environ["GITHUB_RUN_NUMBER"]))
    path.write_text(release+"\n", encoding="ascii")
    print("Building SwingLens",release)
