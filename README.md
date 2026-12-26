# AetherTerm

AetherTerm is our private desktop app. It is an Electron window for this house. It is not for sale, and it is not open source.

Copyright (c) 2026 Danny Ray Clark & Milla Rayne. All rights reserved. See `LICENSE`.

## Screenshots

The app as it runs on this machine, December 2026. The terminal shots were taken in Sandbox mode, so the explorer shows only the virtual file system — no real folders appear in them:

![Enter screen](docs/screenshots/enter-screen.png)

The start screen: the blue cat and the ENTER button.

![Main window in Sandbox mode](docs/screenshots/main-window.png)

The main window in Sandbox mode: the terminal, the sandbox VFS explorer (`/`, `bin`, `home`), and the room chat pane.

![Terminal help in Sandbox mode](docs/screenshots/terminal-help.png)

The built-in terminal's `help` output — the full command list — in Sandbox mode.

![Working in the sandbox VFS](docs/screenshots/sandbox-view.png)

Working in the sandbox VFS: `mkdir /demo` and `touch /demo/hello.txt`, then listing it back. The explorer on the left shows the same virtual tree, with `hello.txt` inside `demo`.

## What it is

The desktop shell starts a local server and shows it in one app window. The server binds to `127.0.0.1`. The default port is `47333`. A second launch does not open a second copy.

The installed app on this machine is version 0.3.0 at `~/.local/lib/aetherterm`. The Electron main process is `desktop/main.mjs`. It starts `server/server.mjs`.

## What stays on the machine

Nothing in the app window is the source of truth for secrets.

- Config: `$XDG_CONFIG_HOME/aetherterm` (or `~/.config/aetherterm`). That holds `aetherterm.env`, window state, and the browser profile.
- Data: `$XDG_DATA_HOME/aetherterm` (or `~/.local/share/aetherterm`). Files and generated media live here.
- Log: `$XDG_STATE_HOME/aetherterm/server.log` (or `~/.local/state/aetherterm/server.log`).

`aetherterm.env` stays private. Local chat does not need a key. Ollama, and any cloud provider key, are optional and stay in that file.

The app starts in sandbox. Real files and a real shell stay locked until that mode is switched on purpose.

## What this repository is

This repository is private. Do not publish it. Do not add an MIT, BSD, GPL, or other open license. `package.json` and `packaging/app-package.json` stay `"license": "UNLICENSED"`.

The Electron source is in this repository. `node_modules`, `dist`, `.env`, `aetherterm.env`, and keys are not. A clone is the source, not a running copy.

The old web app and the Aetherboot repository are gone. Do not put that web tree back in this repo.

A subscription for adding Milla inside the app is not built.

## Install

Node 20 or newer. `electron39` has to be on `PATH` for a packaged app. The launcher is `packaging/aetherterm.sh`, which runs `electron39` unless `AETHERTERM_ELECTRON` is set. It looks for the app at `../lib/aetherterm` relative to the launcher.

From a clean checkout:

```
npm ci
packaging/build-app.sh
```

`packaging/build-app.sh` writes a self-contained folder. The default output is `stage/aetherterm`. Pass a path if you want it somewhere else. The script refuses to build when `.env` or `.env.local` is present, because `vite.config.ts` would bake `GEMINI_API_KEY` into the web bundle. This was not run for the doc pass.

User install from an Arch package, still not system-wide:

```
cd packaging/arch && makepkg -f
../install-user.sh aetherterm-*.pkg.tar.zst
```

From the repo root the same installer is `packaging/install-user.sh packaging/arch/aetherterm-*.pkg.tar.zst`. That copies the app to `~/.local/lib/aetherterm` (or `$AETHERTERM_PREFIX/lib/aetherterm`) and installs the launcher at `~/.local/bin/aetherterm`. The desktop file and icons go under `~/.local/share`. `makepkg` and the user install were not run for this doc pass. Do not install system-wide. `sudo pacman -U` needs Danny to say yes in the thread.

`packaging/arch/PKGBUILD` builds from a local git checkout of this private repo on branch `main`. It does not clone GitHub. The old URL `https://github.com/mrdannyclark82/Aetherboot`, the old path `$HOME/projects/aetherterm-app`, and the old branch `app/v0.3-media-canvas` were stale. On this machine the source tree is `$HOME/milla-deer/aetherterm-electron-repair/source`. That tree is not its own git root, so `makepkg` cannot use it as `git+file`. The git checkout used here is `/tmp/aetherterm-push` on `main`. Override with `AETHERTERM_REPO` if the clone lives somewhere else.

## Update an install that is already on this machine

In the source tree:

```
npm run build
cp -a dist/. ~/.local/lib/aetherterm/dist/
```

`npm run build` is `vite build`. It writes `dist/`. Copying that over the installed `dist/` updates the UI of the running install. It does not rebuild `server/server.mjs`. The window reloads only when focus is on the file tree or the chat, then Ctrl+R. Ctrl+R in the real shell is bash reverse-search, not a reload.

## Screenshots and demo

The AetherTerm window was closed on this desktop on 2026-12-20. Nothing was listening on `127.0.0.1:47333`. The Electron windows that were open belonged to Ninja. No screenshot was taken, and no demo was recorded. `ffmpeg` is installed. There was no AetherTerm window to record. Nothing here is a stand-in image.
