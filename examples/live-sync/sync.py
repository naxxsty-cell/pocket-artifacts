"""
Live sync for a private (encrypted) Pocket Artifacts app.

Collects data from the sources in config.json – local JSON files and JSON URLs – encrypts it
(AES-256-GCM, same key as the app) and stores it in a secret GitHub gist. The app fetches the gist
and decrypts it with the key it saved when it was unlocked. Only changed data is uploaded.

    python sync.py          run forever (every `interval` seconds)
    python sync.py --once   one round, e.g. for a test or a cron job

See README.md in this folder.
"""
import base64
import json
import logging
import os
import sys
import time
import urllib.request
from pathlib import Path

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

HERE = Path(__file__).resolve().parent
CFG = json.loads((HERE / "config.json").read_text(encoding="utf-8"))
KEY = AESGCM(bytes.fromhex(CFG["key_hex"]))

logging.basicConfig(filename=HERE / "sync.log", level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger("sync")


def read_file(path):
    """A JSON file written by any program. UTF-8 or UTF-16 (some Windows tools write that)."""
    raw = Path(os.path.expandvars(os.path.expanduser(path))).read_bytes()
    if raw[:2] in (b"\xff\xfe", b"\xfe\xff") or (len(raw) > 1 and raw[1:2] == b"\x00"):
        return json.loads(raw.decode("utf-16"))
    return json.loads(raw.decode("utf-8-sig"))


def read_url(url):
    req = urllib.request.Request(url, headers={"User-Agent": "pocket-artifacts-sync"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(r.read().decode("utf-8"))


def encrypt(obj):
    iv = os.urandom(12)
    ct = KEY.encrypt(iv, json.dumps(obj, separators=(",", ":")).encode("utf-8"), None)  # tag at the end, as WebCrypto expects
    return {"v": 1, "iv": base64.b64encode(iv).decode(), "ct": base64.b64encode(ct).decode()}


def upload(box):
    body = json.dumps({"files": {CFG["gist_file"]: {"content": json.dumps(box)}}}).encode("utf-8")
    req = urllib.request.Request(f"https://api.github.com/gists/{CFG['gist_id']}", data=body, method="PATCH", headers={
        "Authorization": f"Bearer {CFG['token']}", "Accept": "application/vnd.github+json",
        "Content-Type": "application/json", "User-Agent": "pocket-artifacts-sync"})
    urllib.request.urlopen(req, timeout=30).read()


def main():
    sources = CFG.get("sources", [])
    state, last_read, last_sent = {}, {}, None
    while True:
        now = time.time()
        for s in sources:
            every = s.get("every", CFG.get("interval", 60))
            if now - last_read.get(s["name"], 0) < every:
                continue
            last_read[s["name"]] = now
            try:
                state[s["name"]] = read_file(s["file"]) if "file" in s else read_url(s["url"])
            except Exception as e:
                log.warning("%s: %s", s["name"], e)
        snapshot = json.dumps(state, sort_keys=True)
        if snapshot != last_sent:
            try:
                upload(encrypt({**state, "t": int(now * 1000)}))
                last_sent = snapshot
                log.info("uploaded %s", ", ".join(state) or "(nothing yet)")
            except Exception as e:
                log.error("upload: %s", e)
        if "--once" in sys.argv:
            return
        time.sleep(CFG.get("interval", 60))


if __name__ == "__main__":
    main()
