# mercurius-desktop

**English** | [Русский](README.ru.md) | [中文](README.cn.md)

Desktop client of your own [Mercurius](https://github.com/opencck/mercurius) agent: a messenger next to Telegram and
Slack. This is the first version: sign in, the private chat with the agent, and the lists of your projects and chats.

## Sign in

**With a code from the server** — works even when the agent has no Telegram or Slack:

1. On the server: `docker compose exec app php bin/desktop-code.php`. It prints one line starting with `mdc1.`
   (valid 10 minutes, once).
2. Paste that line into the client. The address comes with it.

The client makes its own device key, checks that the agent proves the instance key named in the line, and registers
over `wss://<address>/connect/ws`. Later sign-ins use the device key; no password. The agent owner sees the client in
`/machine` and can disconnect it there.

**With a key** — for an existing member: the agent owner gives a key with `/apikey new <member number>` in the
private chat; enter the address of the agent (`https://agent.example`) and the key (`mk_…`). The client then connects
to `wss://<address>/api/ws`.

 Plain `http` is accepted only for `localhost`: anywhere else the key
would travel in the clear. The client sees exactly what you see in Telegram — your projects and the ones shared with
you, nothing more.

The key is kept by the system: Windows DPAPI, macOS Keychain, or the Linux secret service. If the system cannot
encrypt it, the key is not saved and you sign in again next time. **Sign out** deletes it. The agent owner revokes a key
with `/apikey revoke <number>`; the client then stops and asks you to sign in again.

## What it shows

- **Private chat** — your messages and the agent's answers, buttons of its messages, files by name.
- **Chats** — your private chat and the chats of your projects (for reference for now).
- **Projects** — name, goal, status and your access.

Messages are shown as plain text: markup from the agent is not rendered.

## Security

- The page has no access to Node.js or the system (`contextIsolation`, `sandbox`, no `nodeIntegration`). The key and
  the connection live in the main process; the page receives state and frames only.
- The Content Security Policy allows only the client's own files: no remote scripts, styles, fonts or connections.
  Icons are built in.
- New windows, navigation away from the page, webviews and browser permissions (camera, microphone, notifications…)
  are refused. A web link opens in your browser.

## Build

Node.js 22.12 or newer.

```
npm ci
npm start        # build and run
npm run check    # type checks, ESLint and tests
```

## License

MIT — see [LICENSE](LICENSE).
