# mercurius-desktop

**English** | [Русский](README.ru.md) | [中文](README.cn.md)

Desktop client of your own [Mercurius](https://github.com/opencck/mercurius) agent: a messenger next to Telegram and
Slack. Sign in, the private chat with the agent, your chats and projects.

## Sign in

**With a code from the server** — works even when the agent has no Telegram or Slack:

1. On the server: `docker compose exec app php bin/desktop-code.php`. It prints one line starting with `mdc1.`
   (valid 10 minutes, once).
2. Paste that line into the client. The address comes with it.

The client makes its own device key, checks that the agent proves the instance key named in the line, and registers
over `wss://<address>/connect/ws`. Later sign-ins use the device key; no password. The agent owner sees the client in
`/machine` and can disconnect it there.

The client reaches the agent only as a device: keys of the WebSocket API (`mk_…`) no longer sign in. Plain `http`
is accepted only for `localhost`: anywhere else the link would travel in the clear. The client sees exactly what you
see in Telegram — your projects and the ones shared with you, nothing more.

The device key is kept by the system: Windows DPAPI, macOS Keychain, or the Linux secret service. If the system cannot
encrypt it, the code is not spent: the client refuses it. **Sign out** deletes the key. When the agent owner
disconnects the device, the client stops and asks you to sign in again.

**Through the bot** — when the agent has Telegram: type the address of the agent, open the link to the bot (or scan
its QR code with your phone) and pick the number the client shows. If someone sent you such a link, press «No» in the
bot.

## On this computer

- **Several agents** — each with its own device key; switch in the header or in the tray menu, add one more, or forget
  the one shown (**Sign out**).
- **Tray** — the icon stays while the client runs; you can keep it running there when the window closes.
- **Notifications** — a message, a card waiting for your answer, or the end of the agent's turn while the window is
  away; a click opens that chat.
- **Start with the system** (Windows, macOS) in the tray, and **Ctrl+Alt+M** to call the window.
- **Files of the agent** are saved where you choose in the system dialog; then «Show in folder».
- **Without the network** the last messages of the chats you opened stay readable, encrypted by the system; what you
  write waits and goes when the link is back.

These are in the settings menu, under language and theme.

**Agent access to this computer** (the monitor button in the header): connect this computer with one button — the
client asks the agent for a code and shows the address, the key and what will be allowed before it joins. Then choose
the folder of work, a folder for each project, folders for files, shells, network and the screen; anything that gives
the agent more is confirmed in a system dialog. While the agent is connected a banner and the tray say so, a strip
over the screen shows while it uses the mouse and keyboard, and the journal lists every command, file and connection.
Pause and «Switch off now» are in the panel and the tray. It is the same `mercurius-connect` as by hand, in its own
folder.

## What it shows

- **Private chat** — your messages and the agent's answers as they are written, the steps of its work with
  the difference of every changed file, buttons of its
  messages, pictures that are files of the chat, other files by name; a stop button while it works; a message that
  did not leave can be sent again without being sent twice.
- **Chats** — the chats you see, by project; open one to read and write in it.
- **Projects** — name, goal, status and your access.
- **Files and git** — the folder of yours, of a project and of your connected machine: the tree, files with an editor,
  changes, history, branches, who wrote each line; commit, fetch, pull and push.
- **Settings** in the header — language (English, Russian, Chinese), theme (dark, black, light), palette of the console; the last view is remembered; kept on this
  computer and applied on the sign-in screen too.

Answers are drawn from Markdown without HTML: a link opens in your browser only after you confirm it; a picture shows
only when it is a file of the chat.

## Security

- The page has no access to Node.js or the system (`contextIsolation`, `sandbox`, no `nodeIntegration`). The key and
  the connection live in the main process; the page gets the texts of the protocol over a narrow bridge, and the main
  process checks what the page sends (a text within the 1 MiB frame).
- The Content Security Policy allows only the client's own files: no remote scripts, styles, fonts or connections;
  pictures of a chat are `blob:` addresses made from bytes the main process fetched with a one-time ticket. Icons are
  built in.
- New windows, navigation away from the page, webviews and browser permissions are refused; the only exception is the
  microphone, for the client's own page, to record a voice message after you press the button. A web link opens in
  your browser.

The protocol, the state, the shell and the render come from [mercurius-ui](https://github.com/opencck/mercurius-ui),
pinned by commit; the main process is bundled with its protocol core from the TypeScript sources.

## Build

Node.js 22.12 or newer.

```
npm ci
npm start        # build and run
npm run check    # type checks, ESLint and tests
npm run connect  # the machine client for this computer from ../connect (needs Go)
npm run dist     # an installer for this system into release/
```

**Releases.** A tag `v<version>` (the version of `package.json`) builds the installers for Windows (NSIS), Linux
(AppImage, deb) and macOS (dmg), x64 and arm64, with the machine client of the release pinned in `connect.json`
(checked by its SHA-256), and publishes them with `SHA256SUMS` and the provenance of the build
(`gh attestation verify --repo opencck/mercurius-desktop <file>`). The installers are not signed yet: Windows
SmartScreen and macOS Gatekeeper ask before the first start.

**Updates.** Once a day the app asks the releases of this repository whether a newer version is out and offers it in
a notification, the settings and the tray. On Windows and in the Linux AppImage and deb, «Update» downloads it from the
release, checks it and restarts the app into it (the deb asks for the password of the system); nothing is installed
until you say so. On macOS the app opens the page of the release, and you install it yourself: an app without a
certificate cannot update itself there. Version 0.1.0 only offers the page. It can be switched off in the settings.

## License

MIT — see [LICENSE](LICENSE).
