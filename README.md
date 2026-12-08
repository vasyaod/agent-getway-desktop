# agent-getway-desktop

**Getway Chat** for macOS, Windows and Linux: [agent-getway](https://github.com/vasyaod/agent-getway)'s
web chat in its own window. It does on the desktop what
[agent-getway-phone](https://github.com/vasyaod/agent-getway-phone) does on Android. You sign in
once with your [auth.f-proj.com](https://auth.f-proj.com) account, and it stays signed in across
restarts. It runs in the tray, notifies you of new agent replies, and badges the unread ones.

## Download

| OS | Intel / x64 | Apple Silicon / ARM64 |
|---|---|---|
| macOS (disk image) | [GetwayChat-mac-x64.dmg](https://github.com/vasyaod/agent-getway-desktop/releases/latest/download/GetwayChat-mac-x64.dmg) | [GetwayChat-mac-arm64.dmg](https://github.com/vasyaod/agent-getway-desktop/releases/latest/download/GetwayChat-mac-arm64.dmg) |
| macOS (zip) | [GetwayChat-mac-x64.zip](https://github.com/vasyaod/agent-getway-desktop/releases/latest/download/GetwayChat-mac-x64.zip) | [GetwayChat-mac-arm64.zip](https://github.com/vasyaod/agent-getway-desktop/releases/latest/download/GetwayChat-mac-arm64.zip) |
| Windows (installer) | [GetwayChat-win-x64.exe](https://github.com/vasyaod/agent-getway-desktop/releases/latest/download/GetwayChat-win-x64.exe) | [GetwayChat-win-arm64.exe](https://github.com/vasyaod/agent-getway-desktop/releases/latest/download/GetwayChat-win-arm64.exe) |
| Linux (AppImage) | [GetwayChat-linux-x64.AppImage](https://github.com/vasyaod/agent-getway-desktop/releases/latest/download/GetwayChat-linux-x64.AppImage) | [GetwayChat-linux-arm64.AppImage](https://github.com/vasyaod/agent-getway-desktop/releases/latest/download/GetwayChat-linux-arm64.AppImage) |
| Linux (Debian/Ubuntu) | [GetwayChat-linux-x64.deb](https://github.com/vasyaod/agent-getway-desktop/releases/latest/download/GetwayChat-linux-x64.deb) | [GetwayChat-linux-arm64.deb](https://github.com/vasyaod/agent-getway-desktop/releases/latest/download/GetwayChat-linux-arm64.deb) |

Every release is on the [Releases](https://github.com/vasyaod/agent-getway-desktop/releases) page.

The builds are **not signed with a publisher certificate**. Each OS asks once:

- **macOS:** the app is only ad-hoc signed (no Apple Developer ID) and not notarized, so
  Gatekeeper blocks a copy downloaded in a browser: the first open says it "cannot be
  opened", "is damaged" or "Apple could not verify" it. Drag it to Applications, then run
  `xattr -dr com.apple.quarantine "/Applications/Getway Chat.app"` once. Or open it once,
  close the dialog, and choose **Open Anyway** in System Settings → Privacy & Security.
  On macOS 14 and earlier, right-click → **Open** also works; macOS 15 removed that. A copy
  fetched with `gh release download` or `curl` is not quarantined and opens directly.
- **Windows:** SmartScreen says "Windows protected your PC". Choose **More info**, then
  **Run anyway**. The installer installs for your user only and needs no admin rights.
- **Linux:** run `chmod +x GetwayChat-linux-*.AppImage` first, or install the deb with
  `sudo apt install ./GetwayChat-linux-x64.deb`. On GNOME the tray icon needs the
  AppIndicator extension. Without it, launching the app again brings the window back.

### Verify a download

Each release carries `SHA256SUMS`, signed keyless with [cosign](https://github.com/sigstore/cosign)
by this repo's `build.yml` on `main`, plus a GitHub build provenance attestation for every file:

```bash
cosign verify-blob SHA256SUMS --bundle SHA256SUMS.sigstore.json \
  --certificate-identity https://github.com/vasyaod/agent-getway-desktop/.github/workflows/build.yml@refs/heads/main \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
sha256sum --check --ignore-missing SHA256SUMS
gh attestation verify GetwayChat-linux-x64.AppImage -R vasyaod/agent-getway-desktop
```

(`--signature SHA256SUMS.sig --certificate SHA256SUMS.pem` works in place of `--bundle`.)

## What it does

- **No chat code here.** The window loads `https://agent-getway.f-proj.com/` itself, so the app
  always runs the chat the gateway is deployed with: folders, archive, images, voice messages
  and commands. The app appends `AgentGetwayChat/1` to its user agent. When the gateway sees
  it, it hides everything but the chat, as it does for the Android app (agent-getway
  `ui/src/appMode.js`, agent-getway#136).
- **Links to other sites** (the swarm session link, GitHub, anything not
  agent-getway.f-proj.com) open in your browser. So does anything the chat opens in a new tab.
  Nothing else can be navigated to inside the window (`src/navigation.js`). Links to a chat
  are the exception: they open in the app (see **Topic links** below).
- **Files the agent sends** (agent-getway#223): images and MP4/WebM videos show in the chat.
  Anything else, PDFs included, is a download card. Clicking it opens a Save dialog in your
  Downloads folder. The app fetches the file with its own sign-in and never hands a gateway file
  URL (`/api/web/chats/<chat>/files/<file>`) to your browser, which is not signed in. When the
  file is saved, a notification says so; click it to show the file in its folder. Downloads
  from anywhere but agent-getway.f-proj.com are cancelled (`src/navigation.js` `'download'`,
  `src/main.js` `saveDownloads`).
- **The window** remembers its size, position and maximized state (`window.json` in the app's
  data folder). If the monitor it was on is gone, it opens centred instead (`src/windowstate.js`).
  Closing the window hides it. The app keeps running in the tray, or in the dock on macOS.
  **Quit Getway Chat** is in the tray menu, and on macOS also in the app menu.
- **The microphone** is the only device the chat may use (voice messages), and only
  agent-getway.f-proj.com may ask for it. macOS asks once.

## Topic links

A topic link points to one Getway chat (agent-getway#308). Agents can hand you one when you ask
"find the topic where we discussed X". The app treats these as topic links
(`src/navigation.js` `topicChatId` and `topicSessionUrl`). `<id>` is the chat's 24-hex id:

| Link | Where it comes from |
|---|---|
| `https://agent-getway.f-proj.com/#/chat/<id>` | the web chat's own address for a chat |
| `https://agent-getway.f-proj.com/chat/<id>` | the path form, live since agent-getway#311, which Android App Links can claim. The gateway answers it with a redirect to `#/chat/<id>` |
| `https://agent-getway.f-proj.com/chat/s/<session id>` | the session form, live since agent-getway#311. This is what an agent hands back after a search: the swarm session id (8 to 64 hex digits and dashes) of the chat's conversation. Only the gateway knows which chat that is; it redirects to `#/chat/<id>`, or shows a "Chat not found" page |
| `getway-chat://chat/<id>` | this app's own scheme. It takes a chat id only, never a session id |

**Message and attachment links** (agent-getway#316) go one level deeper: to one message of a chat,
or to one attachment of it. **Copy link** on a message, a photo, a video, a voice message or a
file puts one on the clipboard (`src/navigation.js` `messageLink`):

| Link | Points to |
|---|---|
| `https://agent-getway.f-proj.com/chat/<id>/m/<message id>` | the message |
| `…/m/<message id>/image/<n>` | image `n` you sent with it (a photo or a video) |
| `…/m/<message id>/voice` | your recording |
| `…/m/<message id>/file/<file id>` | a file the agent sent |
| `https://agent-getway.f-proj.com/#/chat/<id>?m=<message id>&a=<image:n\|voice\|file:id>` | the same, once opened: the gateway redirects the path to it |
| `getway-chat://chat/<id>/m/<message id>[/image/<n>\|/voice\|/file/<file id>]` | the same, through this app's scheme |

The app opens the gateway's own link. The gateway scrolls to the message, marks it, and for a
photo or video opens the viewer. The `#/chat/…?m=&a=` form keeps its query. Anything else under
`/chat/` is not a link the app takes over.

**Inside the app (macOS, Windows, Linux):** clicking a topic link in a chat message switches the
window to that chat, and a message link switches it to that message. A middle click or a
Ctrl/Cmd/Shift click does the same. It never opens the
system browser. Other links behave as before.

**From outside the app** (Telegram, email, a browser, a terminal):

| | `https://…` topic link | `getway-chat://chat/<id>` |
|---|---|---|
| macOS | opens in the browser | opens the app on the chat (Info.plist `CFBundleURLTypes`) |
| Windows | opens in the browser | opens the app on the chat (registered for your user when the app starts) |
| Linux (deb) | opens in the browser | opens the app on the chat (`MimeType=x-scheme-handler/getway-chat` in its `.desktop` file) |
| Linux (AppImage) | opens in the browser | only once the AppImage is integrated into the desktop (see below) |

None of the three desktop OSes lets this app claim an `https` link:

- **macOS:** Universal Links work only for an app signed with an Apple Developer Team ID and carrying
  the `associated-domains` entitlement. The site must also serve
  `/.well-known/apple-app-site-association`. This app is ad-hoc signed (see *Download*).
- **Windows:** "Apps for websites" works only for packaged (MSIX) apps, and the site must serve
  `/.well-known/windows-app-web-link`. This app ships as an NSIS installer.
- **Linux:** a desktop file can claim a scheme only as a whole (`x-scheme-handler/https`), which
  would take over every web link. Nothing can claim just one host.

So an `https` topic link clicked outside the app opens the web chat in your browser, through sign-in,
on that chat (agent-getway#308). A `getway-chat://chat/<id>` link opens the app instead. Telegram
does not make custom schemes clickable, so on the desktop such a link comes from a page, a
shortcut or a terminal, e.g. `open getway-chat://chat/<id>` (macOS),
`start getway-chat://chat/<id>` (Windows) or `xdg-open getway-chat://chat/<id>` (Linux).

When the app is already running, the link brings its window to the front on that chat (or
message). When it isn't, the link starts it on that chat. Windows and Linux also pass an `https`
topic or message link given on the app's command line to the app. **Signed out**, the app shows **Sign in**, and the chat
opens after you sign in. The same happens when the sign-in turns out to have ended while the chat
was loading. Signing out forgets the chat.

**AppImage:** the scheme works once the AppImage has a desktop file, for example through
AppImageLauncher, or one you write to `~/.local/share/applications/getway-chat.desktop` with
`Exec=/path/to/GetwayChat-linux-x64.AppImage %U` and
`MimeType=x-scheme-handler/getway-chat;`, then `update-desktop-database ~/.local/share/applications`.

## How sign-in works

The app uses auth.f-proj.com's OAuth flow for apps (authorization code + PKCE S256,
auth-service#23), the way a desktop app should do it (RFC 8252). `src/oauth.js`:

1. **Sign in** on the start page opens
   `https://auth.f-proj.com/authorize?…&client_id=Getway%20Chat%20Desktop&redirect_uri=http://127.0.0.1:<port>/callback…`
   in **your browser**. You are usually signed in there already. If not, sign in with your
   password, or with Google, which works because it is a real browser. Then **Allow**.
2. For that one answer, the app listens on `127.0.0.1` on a random port. auth-service accepts
   loopback redirects on any port. The app checks `state`, then trades the code for an app
   token `fpu_…` (30 days) at `POST /token`. A request to the port without the right `state`
   is refused and does not end the sign-in. After one answer, or after 5 minutes, the port
   closes.
3. The token is kept in **one place**: the app's cookie jar, as the `fproj_auth` cookie for
   `.f-proj.com` (Secure, HttpOnly, SameSite=Lax, expiring with the token). Electron keeps that
   jar across restarts, encrypted with the OS keychain: Keychain on macOS, DPAPI on Windows,
   libsecret/KWallet on Linux where there is one. No page can read the cookie, no file of the
   app's own holds the token, and it is never logged.
4. The window goes to `https://agent-getway.f-proj.com/#/chat`. The gateway's SSO
   (`server/src/sso.py`) asks auth.f-proj.com about that cookie as it would for any browser
   session. The chat's API calls are the page's own same-origin fetches.
5. **Leaving:** the gateway sends the browser to auth.f-proj.com in two cases: its **Sign out**
   link, and a session that ended (revoked under *Connected apps*, expired, or a password
   change). The app catches every navigation and redirect to auth.f-proj.com and shows its
   start page instead:
   - `/logout…` revokes this app's token (`POST /logout` with the bearer, which signs out only
     this app) and removes the cookie;
   - anything else just removes the cookie.

   Either way, **Sign in** is offered again. auth.f-proj.com's own pages never load inside the
   window.

At launch the app skips the start page if it holds a token with more than a minute left. If
the gateway cannot be reached, the start page says so and offers **Try again**.

*Connected apps* on auth.f-proj.com lists the app as **Getway Chat Desktop**, apart from the
Android app, so either one can be revoked on its own.

## Notifications and the unread badge

While you are signed in, the app reads `GET /api/web/chats` every 30 s with the token as
`Authorization: Bearer`, which the gateway's SSO accepts from apps (`src/poller.js`). For each
chat whose turn just settled, it reads that chat's messages and shows one native notification
for the agent's last message. The title is the chat's title, and the text is a preview of the
reply. The rules are the Android app's `ReplyRules.java`, ported to `src/rules.js`:

- **No first-run flood:** the first poll after sign-in only records what is already there.
- **No noise:** renaming, archiving or moving a chat does not notify, and archived chats never
  notify.
- **One per chat:** a newer reply replaces the chat's older notification.
- **The open chat:** no notification for the chat on screen in the focused window. Other chats
  still notify while the window is in front, but silently.
- **Clicking a notification** brings the window up on that chat.
- **One notifier:** the chat page's own browser notifications are switched off inside the app,
  so a reply is never shown twice.

**The unread badge** counts chats with a reply you have not looked at. A chat counts as read
once it is on screen in the focused window, or when you click its notification. The badge
shows on the tray icon, where the bubble turns solid with a dot in its corner (its tooltip
gives the count), the count on the macOS dock
icon, a dot overlay on the Windows taskbar button, and the count on Linux launchers that show
badges (Unity, Dash to Dock). Signing out clears it.

A 401 means the sign-in ended: the app removes the cookie and shows **Sign in**.

## Develop

Needs Node 22.

```bash
npm install
npm test          # unit tests + src/main.js against a fake Electron (test/fake-electron/)
npm start         # runs the app
npm run dist      # electron-builder for this OS → dist/
```

`npm test` needs no Electron binary (`ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm ci` is enough).
`test/main.test.mjs` runs the real `src/main.js` against a recording stand-in for Electron's
API. It covers the sign-in round trip over a real loopback port, the cookie's flags,
navigation and permission rules, notifications, the badge, sign-out and window state.

`GETWAY_CHAT_SMOKE=<file>` starts the app in its launch check (`smoke()` in `src/main.js`,
run by `ci/smoke.sh`). It uses a throwaway profile. It checks the window, the start page and
its bridge, the tray, that the packaged tray icons load (templates on macOS), the Dock badge
(macOS), the UA marker, the chat's inline media (with `GETWAY_CHAT_SMOKE_MEDIA=ci/media`, which
`ci/smoke.sh` sets: a PNG must decode and an MP4 and a WebM must play in the window, served from
a loopback server with the gateway's headers; the report's `media` says which failed and its
media error), and that a signed-out visit to the gateway is turned back to the start page. It writes the result to `<file>` and exits. agent-getway runs one pod
with a Recreate rollout, so every deploy is minutes of 503: while the gateway answers 5xx or
cannot be reached (in the probe or in the window's own load), the smoke tries it again with a
back-off for up to 12 minutes, and lists each failed try in `attempts` (the probe's answer, the
5xx's `server`, `x-sso-status` and `content-type` headers and body start, and what the load
got). Only the guard turning a real redirect back passes. If one try runs 60 s, the
result also says what the app knew then: `lastGuard`, the URL on screen, whether it was still
loading, a `trace` of the main-frame navigation events and guard steps since the gateway load
began, and a `probe`: what one plain request to the gateway got (status and Location, or the
network error). The stand-in in `test/fake-electron` replays Electron 45's event order for a
redirect cancelled from `will-redirect`. It does not model Chromium's timing or the network,
so the CI smoke is the only real test of that path.

## Brand

The app uses the **Getway Chat** entry from the [vasyaod/icons](https://github.com/vasyaod/icons)
registry, the same one as the Android app: a white speech bubble on **#29B6D1**.
`resources/brand.json` is the registry record, and `resources/icon.png` is its PNG, byte for
byte (`test/brand.test.mjs` checks the sha256). `npm run icons` (`scripts/make-icons.py`, needs
Pillow) makes the app, window, tray and badge icons from that PNG. Commit the result.

The app icon is drawn by that script, not scaled: the registry's bubble, crisp at every size, on
a tile with a top-to-bottom gradient of the brand colour, with a soft shadow under the bubble.
On macOS it follows Apple's icon grid, so it sits in the Dock, Finder and the Cmd+Tab switcher at
the size of its neighbours: a squircle 824 px wide on a 1024 px canvas (straight sides,
continuous corners), transparent padding round it and a drop shadow below it,
`build/icon.icns` with every size from 16 to 512 pt at @1x and @2x (`build/icon-mac.png` is
the 1024 px one, to look at). Windows (`build/icon.ico`, 16 to 256 px) and Linux
(`build/icon.png`) get the same tile almost full-bleed and without the shadow, as icons there
are. On every push the macOS build job uploads `dock-mac`: Dock screenshots of the latest
release beside the new build, which shows its unread badge (`ci/dock-shot.sh`).

The tray icon is the bubble alone, monochrome
like the other icons there, and drawn on whole pixels at 16, 24 and 32 px rather than scaled
down from the PNG: white on Windows and Linux (`tray*.png`), and on macOS a template image
(`tray*Template*.png`, black plus alpha) that the menu bar tints for light and dark mode. While
replies are unread the bubble is solid, with a dot cut free in its top right corner
([preview](docs/tray-icons.png)).

## Releases

`.github/workflows/build.yml` runs on every push. It runs the tests. It then builds every OS
and arch on that OS's runner: macOS on `macos-15`, Linux on `ubuntu-24.04`, Windows on
`windows-latest`, each for x64 and arm64. On each OS it **launches** the native build with
`ci/smoke.sh`: on Linux the AppImage itself under Xvfb, on macOS the `.app`, on Windows the
unpacked `.exe`. On `main` it then publishes the release `v0.1.<run>`:

- fixed asset names (`ci/collect.mjs`), which the links above use through
  `/releases/latest/download/`;
- `SHA256SUMS`, signed keyless with cosign. The signature is bound to this workflow on
  `refs/heads/main`, and the bundle, detached signature and certificate are all published;
- a build provenance attestation for every installer and for `SHA256SUMS`;
- all of it published with the workflow's own `GITHUB_TOKEN`. There is no PAT and no
  cross-repo upload. The job then verifies the attestations and the anonymous download URLs.

The release job runs only in `vasyaod/agent-getway-desktop`. A copy of this tree anywhere else
builds and launches, but publishes nothing.
