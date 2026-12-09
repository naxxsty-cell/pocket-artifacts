# 📱 Pocket Artifacts

Turn **Claude artifacts** and any **HTML page** into real apps on your iPhone home screen: their own icon, full screen without the Safari bar, working offline. No Mac, no Xcode, no Apple developer account.

Put a file into `apps/`, push, and GitHub builds a web app (PWA) and hosts it on GitHub Pages. On your iPhone you add it to the home screen once.

```
apps/
├── tip-calculator/
│   ├── index.html      ← plain HTML, e.g. copied from a Claude artifact
│   └── app.json        ← optional: name, colors, icon
└── react-counter/
    └── App.jsx         ← a React artifact from Claude, compiled automatically
```

## Set up (once, ~2 minutes)

1. **Use this template → Create a new repository** (or fork it). On the free GitHub plan the repository has to be public for Pages.
2. In the new repository: **Settings → Pages → Source: GitHub Actions**.
3. Done. After every push your apps are live at `https://<you>.github.io/<repo>/`.

## Add an app – the easy way

Open **`https://<you>.github.io/<repo>/add/`** in any browser, on your phone too:

1. Paste a GitHub token once (fine-grained, only this repository, *Contents: Read and write*). It stays on that device.
2. Paste the artifact's code or pick a file. HTML and React artifacts are detected automatically.
3. Pick a name, icon color or image, optionally a password.
4. Tap **Create app**. About a minute later you get the link, ready for **Share → Add to Home Screen**.

Passwords are applied in the browser before anything is uploaded: GitHub only ever sees the encrypted app.

## Add an app – by hand

1. Open the artifact in Claude and copy its code (or ask Claude: *"Give me this as an HTML file"*).
2. On github.com: **Add file → Create new file**.
3. Name it e.g. `apps/my-app/index.html`, paste the code, **Commit**.
   React artifacts (with `export default function App`) go into `apps/my-app/App.jsx` instead.
4. Wait about a minute (the **Actions** tab shows progress).
5. Open `https://<you>.github.io/<repo>/my-app/` in **Safari**, tap **Share → Add to Home Screen**.

Folder names: lowercase letters, digits and dashes (`my-app`, not `My App`).

## What you can put in `apps/<name>/`

| Source | What it is |
|---|---|
| `index.html` | Any HTML page or fragment, e.g. a Claude HTML artifact |
| `App.jsx` | A Claude React artifact. JSX is compiled; `react`, `lucide-react`, `recharts` and other imports load from esm.sh; Tailwind is included |
| `dashboard.html` + `data/*.json` | A Claude **Data** dashboard. A small runtime stands in for Claude's (`dash`, d3, theme), with the datasets embedded so it works offline |
| `locked.json` | A **password-protected** app, see below |

## Customize with `app.json`

```json
{
  "name": "Tip Calculator",
  "short_name": "Tip",
  "color": "#3b5bdb",
  "background": "#f4f6fb",
  "icon": "%"
}
```

| Field | Meaning | Default |
|---|---|---|
| `name` | Full name | from the folder name |
| `short_name` | Label under the icon (~12 characters) | `name` |
| `color` | Icon background | `#3b5bdb` |
| `background` | Page and status bar background | `#ffffff` |
| `icon` | 1–3 characters drawn on the icon | first letter |
| `lang` | Page language | `en` |
| `hidden` | Leave the app off the public start page | `false` |

For your own icon, put a square `icon.png` into the app folder.

## Private apps with a password 🔒

GitHub Pages is public. For anything private, keep the plain source in `private/<name>/` (in `.gitignore`, never pushed) and encrypt it:

```
npm install
PASSWORD="your-password" npm run lock -- my-app
```

`private/my-app/` holds either an `index.html` (any page) or a `dashboard.html` + `data/` folder. The command writes `apps/my-app/locked.json` (AES-256-GCM, key derived with PBKDF2), and only that file is committed. Opening the app shows a lock screen; after the password is entered once, the app stays unlocked on that device, offline too. Add `"hidden": true` to its `app.json` so it doesn't show up on the start page.

Need live data in a private app? [`examples/live-sync`](examples/live-sync) shows how a computer you own can push encrypted updates through a secret gist.

## What the build does

- iPhone meta tags: full screen, status bar, safe areas for the notch and Dynamic Island
- Icons in 180/192/512 px plus a web app manifest
- A service worker: works offline after the first launch, CDN libraries included
- A start page listing all apps that aren't hidden, plus the installer at `/add/`

Test locally: `npm install && npm run preview`

## Limits

- **Claude-only features** (connectors, "ask Claude", shared artifact storage) don't exist outside claude.ai. Calculators, tools, games, trackers and dashboards with fixed data work.
- **Storage:** `localStorage` works, but all your apps share the origin `<you>.github.io`, so give keys unique names (`tip:history`, not `data`). Home screen apps keep their own storage, separate from Safari.
- **Public hosting:** everything not encrypted can be opened by anyone with the link. Never put passwords or API keys into an app.
- **Updates:** after a push, an installed app loads the new version the next time it opens online (sometimes it takes two launches).
- No App Store, no widgets, no access to contacts or HealthKit. That needs a native wrapper built with Xcode.
