# mercurius-desktop

[English](README.md) | [Русский](README.ru.md) | **中文**

你自己的 [Mercurius](https://github.com/opencck/mercurius) 智能体的桌面客户端：与 Telegram 和 Slack 并列的消息平台。这是第一个版本：登录、与智能体的私聊，以及你的项目和聊天列表。

## 登录

**使用服务器上的代码** —— 即使智能体没有 Telegram 和 Slack 也可以使用：

1. 在服务器上运行 `docker compose exec app php bin/desktop-code.php`。它会打印一行以 `mdc1.` 开头的代码（10 分钟内有效，只能使用一次）。
2. 把这一行粘贴到客户端中。地址已包含在内。

客户端会生成自己的设备密钥，检查智能体能否证明该行中给出的实例密钥，然后通过 `wss://<地址>/connect/ws` 注册。之后使用设备密钥登录，无需密码。智能体所有者可以在 `/machine` 中看到并断开该客户端。

**使用密钥** —— 适用于成员：智能体所有者在私聊中用 `/apikey new <成员编号>` 生成密钥；输入智能体地址（`https://agent.example`）和密钥（`mk_…`）。此时客户端连接到 `wss://<地址>/api/ws`。

只有 `localhost` 允许使用普通 `http`：其他情况下密钥会以明文传输。客户端看到的内容与你在 Telegram 中看到的完全相同——你自己的项目和共享给你的项目，仅此而已。

密钥由系统保存：Windows 的 DPAPI、macOS 的钥匙串或 Linux 的密钥服务。如果系统无法加密，密钥不会被保存，下次需要重新登录。**退出** 会删除它。智能体所有者可以用 `/apikey revoke <编号>` 吊销密钥；随后客户端会停止并要求重新登录。

## 显示内容

- **私聊** — 你的消息和智能体的回复、智能体消息中的按钮、按名称显示的文件。
- **聊天** — 你的私聊和你的项目聊天（目前仅供查看）。
- **项目** — 名称、目标、状态和你的权限。

消息以纯文本显示：不渲染来自智能体的标记。

## 安全

- 页面无法访问 Node.js 和系统（`contextIsolation`、`sandbox`，不启用 `nodeIntegration`）。密钥和连接位于主进程中；页面只接收状态和帧。
- 内容安全策略（CSP）只允许客户端自身的文件：不加载远程脚本、样式、字体，也不建立其他连接。图标已内置。
- 禁止新窗口、离开页面、webview 以及浏览器权限（摄像头、麦克风、通知等）。网页链接会在你的浏览器中打开。

## 构建

需要 Node.js 22.12 或更新版本。

```
npm ci
npm start        # 构建并运行
npm run check    # 类型检查、ESLint 和测试
```

## 许可证

MIT — 见 [LICENSE](LICENSE)。
