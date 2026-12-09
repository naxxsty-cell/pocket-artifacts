# Example: live data for a private app

Encrypted apps are fixed at the moment you run `npm run lock`. This example feeds **live data** into one, without a server of your own and without making the data public:

```
your computer ──encrypts──▶ secret GitHub gist ──fetch──▶ app on your phone ──decrypts──▶ screen
```

- `sync.py` runs on any computer that has the data. It reads JSON files (written by any program) and JSON URLs, encrypts them with **the same key the app uses** and writes them to a secret gist. It only uploads when something changed.
- The app fetches the gist and decrypts it with the key it saved when you unlocked it. Anyone who finds the gist only sees ciphertext.

## 1. Prepare

1. Create a **secret gist** with one file, e.g. `data.json` with the content `{}`.
2. Create a **fine-grained GitHub token** with only the account permission *Gists: read and write*.
3. Copy `settings.example.json` to `settings.json` and fill in:
   - `gist_id` and `gist_file`
   - `salt` and `iter` from your `private/vault.json` (created by the first `npm run lock`)
   - `sources`: each has a `name` and either a `file` or a `url`; `every` (seconds) slows a source down

## 2. Read the data in your app

Add this to the page before you lock it. It returns the decrypted object, e.g. `{ status: {...}, weather: {...}, t: 1712345678901 }`:

```html
<script>
async function loadLive() {
  const GIST = "https://gist.githubusercontent.com/<you>/<gist-id>/raw/data.json";
  const box = await (await fetch(GIST + "?t=" + Date.now(), { cache: "no-store" })).json();
  const jwk = JSON.parse(localStorage.getItem("pa-key:" + location.pathname));
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "AES-GCM" }, false, ["decrypt"]);
  const b = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b(box.iv) }, key, b(box.ct));
  return JSON.parse(new TextDecoder().decode(plain));
}
</script>
```

Save the last result (e.g. in `localStorage`) so the app still shows something offline.

## 3. Run the sync

**Windows:** copy this folder to the computer, then in PowerShell inside it:

```
powershell -ExecutionPolicy Bypass -File .\setup.ps1
```

It installs Python if needed, asks for the app password and the token, does a test upload and starts the sync hidden at every sign-in.

**macOS / Linux:** `pip install cryptography`, then
`PA_PASSWORD=… PA_TOKEN=… python3 make_config.py` and run `python3 sync.py` (or `sync.py --once` from cron).

`config.json` holds the token and the derived key: it stays on that computer and is in `.gitignore`.
