# Puppy Desktop

A desktop app for Code Puppy in the style of Claude's desktop app: a **Chat** mode
for general questions and a **Code** mode that works inside a project folder you pick.

Built the same way: **Electron + React + TypeScript** (Vite, Tailwind). The app's
brain is your installed Code Puppy, which runs in the background as
`code-puppy --acp` (Agent Client Protocol). Code Puppy keeps updating itself and
the app always uses the current version.

## Set up (new machine, or to get the latest)

```bash
git clone https://github.com/dandavid98/Puppy-GUI.git && cd Puppy-GUI
npm run setup
```

That is the whole install (macOS; needs git, Node 22.9+ and Code Puppy). `scripts/setup.sh` pulls the latest code,
installs dependencies, builds `~/Applications/Puppy.app` and opens it; after that the app updates itself (see
"Updating"). It is safe to rerun. Asking Code Puppy to "set this repo up" should end in exactly this command (see
`AGENTS.md`). On the Walmart network it switches to the internal npm/Electron mirrors by itself (VPN or Eagle WiFi
needed); behind another company's mirror, see the top of `scripts/setup.sh`.

## Run it

- **Puppy.app** in `~/Applications` (installed by `npm run setup`; drag it to the Dock), or
- **Double-click** `Start Puppy.command` in Finder (builds, then runs from source; does not self-update), or
- `npm run dev` for development (UI changes reload live).

Only one Puppy runs per data folder; opening a second one just focuses the first.

### Updating

**Settings > About > Update Puppy** brings the installed app up to date from its own source. It runs `git fetch`, and if
there is something new it asks, then closes Puppy and a helper (`scripts/update-app.sh`) catches up with GitHub,
runs `npm install` (only if `package-lock.json` changed) and `npm run package:mac`, and reopens the app. Progress and
errors go to `update.log` in the data folder. It needs the source folder the app was built from (recorded in the app by
`make-app.sh`), plus git, node and network access to the remote; `scripts/tool-path.sh` finds node even from an app
opened in Finder (nvm included).

Your own changes never stop it: `scripts/catch-up.sh` drops npm's rewrite of `package-lock.json`, sets uncommitted
edits aside with `git stash`, and replays your commits on top (or keeps clashing ones on a `puppy-saved-<time>` branch),
and the reopened app says once what it set aside and how to get it back (`update-note.txt`). It will not move untracked
files of yours that the update would overwrite: `pullBlocker` finds those before Puppy closes and says so. If something
fails after Puppy has closed (no network, `npm install`, the build), the installed app is left alone and reopens with the
reason (`update-failed.txt`); both notes are read by `takeUpdateNews`. `src/main/updateScript.test.ts` runs the real
script against throwaway repos. It is for the installed `Puppy.app` only; from source, `git pull` and restart.
("Restart Code Puppy" is separate: it only restarts the `code-puppy` processes, and Code Puppy updates itself when it
starts.)

### Stuck on an old version? One paste

For anyone whose Puppy will not update itself (a copy older than these fixes, edited scripts, an old copy of the app
still open), this one line in **Terminal** (not inside Puppy: it quits Puppy) brings it fully up to date:

```bash
cd "$(plutil -extract puppySource raw -o - ~/Applications/Puppy.app/Contents/Resources/app/package.json)" && git fetch -q origin && bash -c "$(git show origin/main:scripts/get-latest.sh)"
```

It runs the newest `scripts/get-latest.sh` straight from GitHub, so it works from any old version: it quits Puppy,
catches up with GitHub (losing nothing, as above), moves old copies of `Puppy.app` that updates never reach to the Trash,
and runs `npm run setup`. `src/main/getLatest.test.ts` runs it against throwaway repos.

## Develop

```bash
npm install                            # needs Node 22+ and Code Puppy installed
npm test                               # unit tests (Vitest)
npm run test:e2e                       # drives the real app + real code-puppy (Playwright)
PUPPY_APP=~/Applications/Puppy.app/Contents/MacOS/Puppy npx playwright test e2e/packaged.spec.ts   # smoke-test the installed app
npm run typecheck
```

### Behind a mirror or proxy

If your network blocks npm or GitHub (a company Artifactory, say), keep that configuration out of git:

- `.npmrc` (gitignored): copy `.npmrc.example` and set `registry=` to your mirror. The lockfile points at the public npm registry; npm swaps in your mirror's host.
- `.env.local` (gitignored): `ELECTRON_MIRROR=https://your-mirror/.../electron/releases/download/` so the postinstall can fetch the Electron binary.

`npm run setup` writes both for you: automatically on the Walmart network, or from `PUPPY_NPM_REGISTRY` and `ELECTRON_MIRROR` (see the top of `scripts/setup.sh`).

## Layout

| Path | What lives there |
|------|------------------|
| `src/shared/api.ts` | The one contract between main, preload and UI (types + IPC channel names) |
| `src/main/acp/` | Spawning code-puppy, the ACP connection, permission prompts, stdout cleanup |
| `src/main/workspace.ts` | Chat vs code sessions, rename/delete, smart titles, model list (only sessions this app created) |
| `src/main/preview.ts`, `pathGuard.ts` | Private `puppy-preview://` scheme + the folder allow-list behind the preview panel |
| `scripts/setup.sh` | One-command install / bring-up-to-date (`npm run setup`) |
| `scripts/version.cjs` | The version: package.json's major.minor + commit count, shared by the build and `make-app.sh` |
| `scripts/make-app.sh` | Assembles and signs `Puppy.app` without electron-builder (blocked network) |
| `native/dictate/`, `scripts/build-dictation.cjs` | The Swift helper behind the mic button, and the script every build runs to compile it into `out/native/` |
| `build/` | App icon source (SVG), rendered PNG and `.icns` |
| `src/preload/` | The narrow `window.puppy` bridge (context isolation + sandbox on) |
| `src/renderer/src/state/` | Pure reducers that turn ACP updates into a conversation |
| `src/renderer/src/components/` | Sidebar, home, thread, composer, tool cards, permission cards |

## Gotchas

- Code Puppy prints terminal colour codes to stdout before the first JSON-RPC
  message; `jsonLinesOnly` strips them or `initialize` never gets an answer.
- npm 11 skips dependency install scripts, so `scripts/ensure-electron.cjs`
  downloads the Electron binary (it honours `ELECTRON_MIRROR`; see "Behind a mirror or proxy").
- **A conversation open on screen always has a sidebar row** (`state/store.ts`: `withRow` and the `sessions` case). The row appears
  when the first message is sent, not when the reply ends, and the real list never removes an open conversation. The conversations
  and the folders load independently (`state/loadLists.ts`): if one cannot be read the other still shows, and a message says which
  one failed (only while Code Puppy claims to be ready, so an outage is not reported twice).
- **Pins and folders** (`src/main/organizer.ts`, `folders.ts`, `src/renderer/src/lib/organize.ts`). Both are our own bookkeeping, never
  Code Puppy's: `pinned`/`folderId` live in `sessions.json`, the folders themselves in `folders.json`. A folder belongs to one tab
  (chat or code) and the main process refuses to file a chat in a code folder. Deleting a folder keeps its conversations. The
  sidebar treats a conversation with an unknown folder as unfiled, so nothing can vanish. Order: pinned chats, folders (pinned first,
  then A-Z), then the rest by day. A pin inside a folder stays inside it.
- **Big images are shrunk before sending** (`src/renderer/src/lib/attachments.ts`). We accept up to 30 MB, but anything over
  ~3.5 MB is re-encoded in the renderer (lossless PNG if that fits, else JPEG at falling quality/size, long edge <= 2048)
  and the composer says so. Smaller images are sent byte for byte. An unshrunk 9.7 MB image got no reply from the model.
- Code Puppy's model is a global setting, so the model picker is app-wide (and changes it for the terminal too).
- `session/close` is "Method not found" in code-puppy (its SDK gates it behind the unstable protocol), so deleting a
  conversation also removes its files from `~/.code_puppy/autosaves/acp` itself (`src/main/acp/sessionStore.ts`).
- The model list needs a session, so a throwaway one is opened and closed to read it (same trick for smart titles).
- **Context meter** (left of the model picker; click it for "9.5k of 272k tokens used", the percentage and what is left): ACP only reports token totals *summed over every model request in a turn*,
  so `estimateContext` (src/main/context.ts) recovers the last request's size assuming linear growth from the previous
  turn. Exact for turns without tool calls, an estimate otherwise (the tooltip says so). The stable SDK types hide
  `usage`; `readTurnUsage` reads it defensively. Window sizes come from code-puppy's `models.json`/`extra_models.json`.
- **Quota rings** show the user's REAL quota, not a local guess. Code Puppy builds with a quota service (some organizations' do) expose it as a
  rolling block with two buckets, *all models* and a smaller *large models* one carved out of it (plus requests and a
  reset time), and per-model "burn rates" (0 = free, 1 = most expensive). Puppy never touches the user's token: it runs
  a tiny script inside code-puppy's own Python (`src/main/quota.ts`) that calls code-puppy's own fetch function.
  Quota is per CLASS of model, so a model's ring shows the bucket that applies to it (`src/renderer/src/lib/quota.ts`).
  The server does not publish which models are "large"; we infer burn rate >= 1 (`LARGE_MODEL_MIN_BURN_RATE`), which
  fits the one refusal on record. Unknown models get no ring, never a made-up 0%. Without a quota service the quota UI says
  "unavailable".
  Freshness: polled every 5 min, after each turn, and when the model menu opens; plus a one-shot read at the user's OWN
  reset time (each reading says how many seconds remain, so nothing is hard-coded and every user gets theirs), and on
  wake from sleep (timers do not count sleep). The on-screen "resets in" ticks every 15s (`useNow`). `PUPPY_LIVE_QUOTA=1 npx vitest run
  src/main/quota.test.ts` checks it against the real service.
- **One code-puppy process per project folder** (`src/main/acp/agentPool.ts`). Code Puppy's shell tool and its idea of
  "the current directory" come from the folder the *process* started in, not the ACP session's folder, so a shared
  process ran every command in the wrong place. Each folder now gets its own `code-puppy --acp`, started lazily in that
  folder (pre-warmed when you pick it). Chats and throwaway sessions share the process in the chat folder, which is
  also the app's status. Sessions are routed by folder (`Workspace.contextFor`); permission answers go back to the
  process that asked. Processes are not reaped when idle (a reaped one would need a silent `session/load`).
- **Previews open by themselves** (Settings > Previews turns it off): a completed *edit* of an html/image file, or a
  local URL a command printed / the reply mentions (only once the server answers, via `waitForServer`). Never when
  merely reading a file, never while a saved chat replays (`Thread.replaying`). Localhost pages are framed with
  `allow-same-origin` (they need their own origin); the app refuses to frame its own origin, and `X-Frame-Options` /
  `frame-ancestors` are stripped for localhost sub-frames only (`withoutFramingBlocks`).
- Electron treats an executable named `Electron` as a dev copy, so `make-app.sh` renames it to `Puppy`.
- **Packs** (`src/shared/packs.ts`, `src/main/packs.ts`, `packService.ts`, `packMarketplace.ts`, `builtinPacks.ts`). A pack is a team's setup in
  one piece: rules, MCP servers, starter questions and `/shortcuts`. It is saved as an ordinary **Code Puppy JSON agent** tagged
  `puppy-pack`, in `~/.code_puppy/agents`, so it works in the terminal and **is shared through the Puppy Agent Marketplace**
  (Code Puppy's own `marketplace_*` functions, run like the MCP marketplace's): a teammate installs it from Packs > Find packs, and
  Code Puppy's installed-agent auto-update delivers new versions. The agent's `system_prompt` is the pack's instructions; what only
  Puppy uses rides in a `<!-- puppy-pack:v1 {...} -->` block at its end, the one field the marketplace keeps as written.
  *How a pack changes a chat:* ACP's `set_mode` is a no-op and the current agent is per Puppy process, so instead each pack gets a
  folder (`<userData>/packs/<id>`) whose `.code_puppy/AGENTS.md` Code Puppy reads as that chat's rules (10,000 characters per file;
  `MAX_INSTRUCTIONS` leaves room). Each folder already gets its own Code Puppy process. Its servers are saved **switched off**
  (`McpService.ensure`) and handed only to chats that ask for them (`sessionServers(include)`), so a pack never changes other chats.
  The chat remembers its pack (`SessionMeta.packId`) and reopens in the pack's folder, picking up newer rules. Shortcuts are
  expanded in the renderer before sending, so the chat shows the prompt that was really sent. Sharing asks who it is for, because
  the marketplace has exactly three access levels (`public`, `private` = only the author, `ad_group` = one AD group, the way to reach
  teammates and nobody else); `accessProblem` checks the choice before anything reaches Code Puppy. The marketplace needs its sign-in,
  the same `marketplace_token` the MCP servers page signs in to, so the Packs page offers a Sign in button right beside that error.
  E2E must never press Share (the marketplace is real); `e2e/packs.spec.ts` only checks the dialog and the read-only search. The built-in **Seller Insights** pack lists real marketplace servers (Seller360, WFS Business Insights,
  Annie, Aspectiva, Payments, Items Catalog, Eligibility, Datascout); its instructions say plainly which BigQuery tables the team
  could not read and that `wmt-ce-txn-dev.war_room_synthetic` is synthetic. Saving a built-in pack makes the user's own copy.
- **Editing a chat's past is real, not cosmetic** (`src/main/history.ts`). Rewording a reply, "Save to chat" in the canvas, and
  editing a sent message (which forgets it and everything after) rewrite Code Puppy's own saved history
  (`~/.code_puppy/autosaves/acp/<session>.json`, pydantic-ai messages in a `format: 2` envelope), then `session/load` it again:
  that builds a fresh agent from the file and replays it, so the model genuinely remembers the edit and it survives restarts. Safe
  only while the chat is idle (Code Puppy saves when a turn ends; `Workspace.editHistory` refuses mid-turn), and Chat chats only
  (forgetting would not undo a code session's file changes). Messages are found by kind + text + how many identical ones came
  before (`targetOf`), compared without whitespace (`@shared/sameText`: replay trims each part and the window runs them together).
  Anything that does not match exactly, or an unknown envelope format, changes nothing. Canvas requests carry the draft in
  `<draft>` tags (`lib/rewrite.ts`), which the chat folds away.
- **Servers behind a proxy** (`proxyRoutes.ts`, `agentEnvironment.ts`, `McpService.proxyEnvironment`). Walmart's PAC file sends some addresses
  (not its own) through a proxy. A browser follows the PAC; Code Puppy does not: it uses a proxy only when `HTTPS_PROXY` is in its
  environment, read once as it starts. So Puppy asks Electron's resolver (`session.resolveProxy`, which reads the system PAC) about each
  server of the person's own, and when one needs a proxy it starts Code Puppy with that proxy and Walmart's NO_PROXY list; adding or
  removing such a server starts Code Puppy again, only if that environment changed. The add-time check runs with the same environment, so
  a check that passes means a chat will too. Two things that look like bugs and are not: Code Puppy's Walmart plugin adds `localhost` and
  `127.0.0.1` to NO_PROXY itself every time it starts, so those are never proxied (`staysDirect`); and httpx writes an IPv6 address into a
  proxied plain-http request without its brackets. So no test can have a working server behind a proxy: `e2e/mcpProxy.spec.ts` checks who
  asked the proxy for what, and `PUPPY_DESKTOP_PROXY_ROUTES` (JSON, host to route) stands in for the system's rules.
- **Tables and charts in the chat** (`src/shared/chartSpec.ts`, `presentation.ts`, `components/Chart.tsx`, `chartShapes.tsx`, `lib/tableAlign.ts`).
  A fenced block whose language is `chart`, holding JSON (`type` bar/hbar/line/pie, `title`, `unit`, `labels`, `series`), is drawn as SVG in the
  chat's own colours, with a text description for screen readers and a "Show data" table; no chart library. A block that is still being
  written, or is whole but wrong, stays visible as code (with the reason when it is whole). Markdown tables scroll sideways in their own card and
  number columns line up on the right. The model is *asked* to write this (a short answer, a table, a chart where the numbers have a shape) by
  `PRESENTATION_RULES`, which `agentsMd` adds to every pack's AGENTS.md and `writeRules` puts in the plain-chat folder. They take only the room
  Code Puppy's 10,000-character cut leaves (`fitRules`: all, a short form, or none), so the pack's own words are never what is cut. The
  example in the rules is parsed by a test, so the rules and the renderer cannot drift apart. Whether a model follows them is its choice.
- **Tokens that renew themselves** (`src/main/tokenRenewal.ts`, `renewalWindow.ts`, `connections.ts`). A connection can name where its renewal
  page keeps the login token in the browser (a local storage key, plus a path into its JSON, e.g. ProductWatch's `auth-storage` / `state.token`).
  Puppy then opens that page in a window of its own (a separate saved profile, `persist:connection-renewal`, so the Walmart sign-in is
  remembered; sandboxed, https only, no device permissions) and writes the new token, and whose it is, into the connection's file. That is the
  only write Puppy makes to a user's token file; every other line stays as it was, the file keeps its permissions, and a symlink stays a link.
  It first *forgets the site's local storage* in that profile: otherwise the page would hand back the token Puppy saved last time, and only a
  token that ends later than the file's is taken. Storage is read only while the window is on the renewal page's own origin, never on the
  sign-in page it passes through. A token for a different account than the file's is refused. In a token's last day Puppy tries quietly (no
  window, 45 s, at most once an hour, checked every 15 min and on wake); the Renew button tries with the window, which shows only if signing
  in takes more than 3 s. Whether a quiet try works depends on the site: one that signs in again by itself through Walmart's single sign-on
  renews unseen; one that waits for a click needs the button.
- **Any file can be dropped in** (`lib/attachments.ts`, `main/promptBlocks.ts`, `main/attachedFiles.ts`, `shared/fileKinds.ts`). Code Puppy's ACP layer
  (`plugins/acp/content.py`) can take only text and images: a workbook or deck sent as a resource arrives as the words "binary resource". So
  images and small text still go in the message, and every other file (spreadsheet, deck, PDF, a text file over 512 KB) is **not sent**: it
  becomes a `file` attachment holding its real path (`webUtils.getPathForFile`, reached through `pathOf` and `FilePathContext`; a plain `File`
  cannot say where it is), and `promptBlocks` tells the model where it is, before the question (editing a message finds it by what was typed,
  so the typed text stays last). Code Puppy then opens it with its own tools, as in the terminal; Puppy does no parsing. Code Puppy's own
  Python has no Office libraries, so how it reads a file is its choice (it managed workbooks and decks in testing, by unzipping or system
  Python). A path can go stale: `workspace.prompt` names a file that has been moved or deleted before sending. A pasted file has no path and
  is turned away with that explanation. `e2e/fixtures` holds a real workbook and deck with facts only found by opening them.
- **The Dock icon hops when a prompt finishes while Puppy is behind other windows** (`main/dockBounce.ts`, wired in `main/index.ts`). It listens to
  `Workspace`'s `finished` event, not `turn`: `turn` comes once per model request (a fallback switch, and the smart-title request, each add one), whereas
  `finished` comes once per prompt, with no stop reason if the request failed. `informational` is one second of bounce; `critical` would go on
  until you came back. No bounce while the window is focused, for a prompt you stopped yourself, or off macOS (`app.dock` is missing there).
  `e2e/dockBounce.spec.ts` swaps `dock.bounce` for a recorder, since a bounce cannot be seen from a test.
- **The mic button (dictation)** sits beside Send: click to start, click again to stop; the words go into the draft at the caret as they are heard, and Send
  waits until it is stopped. It runs **on this Mac, with Apple's own speech engine** (`SpeechAnalyzer`, macOS 26+), English only, nothing sent anywhere.
  - *Why a Swift helper:* Chromium's `webkitSpeechRecognition` does not work in Electron (no Google key, and it would send audio away), and Puppy
    deliberately denies the microphone to all web content (`sitePermissions.ts`), so previews cannot switch it on. `native/dictate/main.swift` listens and
    prints one JSON line per update (`preparing`, `ready`, `text`, `done`, `error`); `main/dictation.ts` runs it and `main/dictationHelper.ts` reads its lines
    and puts errors in plain words. A line saying `stop` on its stdin, or stdin closing (Puppy gone), ends it: it must never keep the mic open for nobody.
  - *Build:* `electron-vite build` runs `scripts/build-dictation.cjs`, which compiles it into `out/native/puppy-dictate` (so `make-app.sh`'s copy of `out/`
    carries it, and updates too). On anything but macOS 26 with the command line tools it is skipped with a warning, and `usableHelper` finds no helper, so
    there is simply no mic button. The helper is built with an embedded Info.plist, and `make-app.sh` sets Puppy's own `NSMicrophoneUsageDescription`.
  - *Text arrives as the whole thing so far,* not a diff: finished sentences (punctuated, "Q3") plus a tail that keeps changing. `withDictation` always rebuilds
    from the draft either side of the caret as it was at the start, so each update replaces the last.
  - *The first go* fetches Apple's English model (`preparing`, a second or so here). If it cannot be fetched the message names the VPN.
  - *Testing:* a real microphone cannot be used in a test (and macOS asks its own permission question). `PUPPY_DESKTOP_DICTATION_FILE=clip.aiff` makes the helper
    read that recording instead, then wait to be stopped, feeding silence like a live mic does (without it the engine never settles on the last words). The
    e2e specs make the clip with `say`. **The microphone path itself (`hearMicrophone`) is only covered by trying it by hand.**
  - *Permission:* macOS asks once, for Puppy. The ad-hoc signature changes with every build, so macOS may ask again after an update.
