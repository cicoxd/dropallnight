# DropAllNight agent (`dropallnight.exe`)

The thin client that runs on the **buyer** and **seller** virtual machines. It is a remote
browser and a status window, nothing more: every decision (which page, which field, whether to
buy) is made on the server and arrives as a command over one WebSocket. The agent executes the
command in a Google Chrome it controls and reports the result. Scripts the server sends are run in
the page and are never written to disk or logged.

## Run in development

```bash
npm install                      # at the repository root, once
npm run dev --workspace=apps/agent
```

`DAN_SERVER_URL` sets the default server shown on the login screen (default `http://localhost:4000`).
`DAN_CHROME_PATH` overrides the Chrome executable if it is not in the usual place.

## First run (pairing)

1. **Giriş** – sign in with your panel account (`POST /api/agent/login`).
2. **Mağaza ve rol** – pick the store and whether this machine is the *buyer* machine
   (amazon.com, SellerRunning, Comfyship) or the *seller* machine (amazon.co.uk Seller Central,
   SellerRunning, Comfyship). The app calls `POST /api/agent/claim` and stores the returned
   long-lived agent token, encrypted with Electron `safeStorage`, in `device.json` under the app's
   user-data folder. The token is bound to a machine id derived from hostname + OS user + a random
   seed created on first run.
3. **Aktif** – from now on the app opens straight to this screen. Nothing on it is clickable.
   It shows the store, the role, server and Chrome state, the current job's status text and the
   last twenty log lines.

`Ctrl+Shift+L` inside the window unpairs the machine (deletes the token, returns to the login
screen). Removing the machine in the panel has the same effect at the next connection.

## Chrome profile

The agent launches the machine's installed Google Chrome with its own profile:

| OS | Profile folder |
|---|---|
| Windows | `%APPDATA%\DropAllNight\chrome-profile` |
| macOS | `~/Library/Application Support/DropAllNight/chrome-profile` |
| Linux | `~/.config/DropAllNight/chrome-profile` |

Sign in to Amazon, SellerRunning and Comfyship **in that Chrome window** once. Sessions persist
with the profile, so later runs need no sign-in. If Chrome is already running from that profile
with the debugging port open, the agent reuses it instead of launching a second one. One tab is
kept per purpose (`source`, `amazon`, `comfy`, `seller`, `scratch`) and created lazily.

## Build

```bash
npm run build --workspace=apps/agent             # plain JS in dist/
npm run build:protected --workspace=apps/agent   # obfuscate + V8 bytecode for the main process
npm run dist --workspace=apps/agent              # protected build + installers in apps/agent/release/
```

Targets: Windows NSIS installer (`DropAllNight-Setup-<version>.exe`), macOS DMG, Linux AppImage.
Windows installers are built on Windows (or a Windows CI runner); building the NSIS target from a
Mac needs Wine and is not part of the normal flow.

### What the protection does

`build:protected` runs `javascript-obfuscator` (control-flow flattening, RC4 string array, dead
code injection; the self-defending and debugger-trap options are off because both break once
the source is replaced by bytecode or no devtools exist) over the main process and then compiles every module to V8
bytecode with `bytenode` inside a real Electron main process, deleting the JavaScript sources.
The packaged app contains a two-line loader plus `.jsc` files.

### What it does not do

- Bytecode and obfuscation raise the cost of reading the client; they do not make it unreadable.
  A determined person with a debugger can still trace what the agent does. That is why the agent
  contains no business logic: there is nothing valuable to recover from it. Keep it that way —
  never move selectors, prices, flag rules or flow steps into this app.
- The agent token on disk is protected by the OS keychain (`safeStorage`), which means anyone who
  can run code as the same OS user can decrypt it. Treat the VDS like a server: one user, no
  shared sessions, and revoke the machine from the panel if it is ever cloned.
- Nothing here protects the Chrome profile. Whoever has the profile folder has the logged-in
  sessions of Amazon, SellerRunning and Comfyship.
- Bytecode is tied to the exact Electron/V8 version it was compiled with. Rebuild when Electron
  is upgraded.

### Verifying a protected build locally

```bash
npm run build:protected --workspace=apps/agent
npm run start --workspace=apps/agent
```

The login window must appear exactly as in development. If the process aborts at start, the
bytecode was compiled for a different Electron than the one installed — re-run the protected
build after `npm install`.
