"""Reject committed environment credentials and recognizable API key strings."""

import re
import subprocess
from pathlib import Path

files = subprocess.check_output(["git", "ls-files"], text=True).splitlines()
for name in files:
    if name == ".env":
        raise SystemExit("Do not commit .env")
    p = Path(name)
    if p.is_file() and p.stat().st_size < 1_000_000:
        text = p.read_text(errors="ignore")
        if re.search(r"sk-(?:or-v1-)?[A-Za-z0-9]{32,}", text):
            raise SystemExit(f"Possible credential in {name}")
print("No recognizable tracked credentials.")
