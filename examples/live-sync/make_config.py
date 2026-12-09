"""Writes config.json from settings.json, the app password and a GitHub token.

Password and token come from the environment variables PA_PASSWORD and PA_TOKEN, never from the command line.
The salt and iteration count must match private/vault.json, so the key equals the one the app derives.
"""
import base64
import hashlib
import json
import os
import sys
from pathlib import Path

here = Path(__file__).resolve().parent
s = json.loads((here / "settings.json").read_text(encoding="utf-8"))
key = hashlib.pbkdf2_hmac("sha256", os.environ["PA_PASSWORD"].encode(), base64.b64decode(s["salt"]), s["iter"], 32)
if s.get("key_check") and hashlib.sha256(key).hexdigest()[:12] != s["key_check"]:
    sys.exit("WRONG PASSWORD")
(here / "config.json").write_text(json.dumps({
    "gist_id": s["gist_id"], "gist_file": s["gist_file"], "interval": s.get("interval", 60),
    "sources": s.get("sources", []), "token": os.environ["PA_TOKEN"].strip(), "key_hex": key.hex(),
}, indent=2), encoding="utf-8")
print("config.json written")
