<p align="center">
  <img src="icons/logo.svg" width="84" height="84" alt="LingoWA Logo" />
</p>

<h1 align="center">LingoWA</h1>

<p align="center">
  WhatsApp Web &amp; Telegram Web (A / K) 实时双向翻译、引用回复翻译、语音消息转文字与通话双语字幕 Chrome 扩展（独立本地密钥版）
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Version-v3.1.0-0d9488.svg" alt="Version: v3.1.0" />
  <img src="https://img.shields.io/badge/Platforms-WhatsApp%20%26%20Telegram%20Web-2aabee.svg" alt="Platforms: WhatsApp & Telegram Web" />
  <img src="https://img.shields.io/badge/Manifest-V3-0f766e.svg" alt="Chrome Manifest V3" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-10b981.svg" alt="License: MIT" /></a>
  <a href="https://github.com/nnkk000023"><img src="https://img.shields.io/badge/Author-%40nnkk000023-10b981.svg" alt="Author" /></a>
</p>

---

## 支持平台

| 平台 | 支持范围 | 界面与交互适配 |
| :--- | :--- | :--- |
| **WhatsApp Web** | `web.whatsapp.com` | 顶部客户国家/时区/货币信息条、Lexical 输入框替换、语音转文字与通话双语字幕 |
| **Telegram Web K** | `web.telegram.org/k/` | 适配新版 `[data-message-text-source]` 正文、`.reply` 引用、单行悬浮毛玻璃操作栏、ProseMirror 输入框、浅色 / `night` 深色主题与只读频道 |
| **Telegram Web A** | `web.telegram.org/a/` | 适配 `.text-content` 正文、`.EmbeddedMessage` 引用、单行悬浮毛玻璃操作栏、ProseMirror 输入框、浅色 / `theme-dark` 深色主题与只读频道 |

## 核心特性

- **完全本地独立 · 无需登录无会员**：无任何第三方中转服务器、账号体系或订阅限制；默认即内置免费的 Google 翻译引擎，填入自有 API Key 即可直连 DeepSeek AI / DeepL / 语音识别服务。
- **实时双向消息翻译**：自动翻译 WhatsApp Web 与 Telegram Web（Web A / Web K）收到的多语种消息，支持自定义译文颜色、字号、显示/弱化原文，以及在输入框回车自动翻译发送或点击「翻译并发送」（Telegram 只读频道亦支持接收消息与扫屏翻译）。
- **零遮挡自适应 UI**：Telegram 端采用单行毛玻璃悬浮操作栏，通过 `ResizeObserver` 动态对齐原生输入框并自动为消息列表增加上下留白，避免遮挡最新消息；深色模式下对发出气泡自动启用高对比度译文样式。
- **引用回复精准翻译**：独立识别并翻译消息气泡中的引用原文与正文，即使关闭「翻译我发送的消息」，自己回复时引用的客户外语内容依然准确翻译。
- **客户语音消息转文字并翻译**：支持静默获取语音消息（含 `blob:` 与 Telegram 同源流媒体音频）并转写为文字后再翻译，支持 **Groq Whisper**、**硅基流动 SenseVoice**（国内直连）、**OpenAI Whisper**、**自定义 OpenAI 兼容接口** 以及 **Chrome 135+ 浏览器内置识别**。
- **AI 上下文关联翻译（可开关）**：使用 DeepSeek AI 时可自动携带当前对话最近 4 条历史消息（及引用内容）作为语境参考，显著提升代词指代、报价与外贸业务术语的翻译准确率。
- **性能与 Token 优化**：
  - 视口优先懒加载翻译，自底向上优先翻译当前屏幕内消息，滚动查看历史时按需加载；
  - 保持 DeepSeek 静态系统提示词以最大化命中前缀缓存（KV Prefix Cache），支持批量合并请求（最高 12 条/批）；
  - 发送译文自动写入反向缓存、本地同语种检测跳过、纯邮箱/运单号自动过滤。
- **客户信息辅助与备份**：检测到手机号时展示国家、当地时间、工作状态与货币（未公开手机号的 Telegram 会话保持顶部简洁，在底部操作栏提供专属语言切换），支持一键导出客户联系人 CSV 与 vCard 通讯录；提供 WhatsApp / Telegram 网页通话双向实时字幕。

## 安装方法（开发者模式）

1. 下载或克隆本仓库到本地：
   ```bash
   git clone https://github.com/nnkk000023/LingoWA.git
   ```
2. 打开 Chrome 浏览器，地址栏输入 `chrome://extensions/` 并打开右上角 **开发者模式**。
3. 点击 **加载已解压的扩展程序**，选择本项目的 `LingoWA` 文件夹。
4. 打开 [WhatsApp Web](https://web.whatsapp.com/) 或 [Telegram Web](https://web.telegram.org/) 即可开始使用（默认界面语言为简体中文）。

## v3.1.0 更新日志

- 新增 **Telegram Web K**（`web.telegram.org/k/`）与 **Telegram Web A**（`web.telegram.org/a/`）完整支持。
- 新增跨平台 DOM 适配器 `utils/platform-adapter.js`，适配 Telegram 2026 新版消息结构、引用回复、语音流捕获与 ProseMirror 编辑器。
- 新增 Telegram 零遮挡单行毛玻璃操作栏、`ResizeObserver` 动态留白、只读频道模式及浅色/深色主题高对比度适配。
- 扩展后台语音转写、通话双语字幕、弹窗与设置页对 `web.telegram.org` 标签页的支持。

## 引擎与语音识别配置说明

- **文本翻译引擎**：
  - **Google 翻译（默认）**：开箱即用，免密钥，内置多路免费兜底链。
  - **DeepSeek AI**：在扩展设置页填写自己的 [DeepSeek API Key](https://platform.deepseek.com/api_keys)，密钥仅保存在本地 `chrome.storage.local`，直连官方接口。
  - **DeepL**：填写个人 DeepL API Key 即可启用。
- **语音消息转文字（STT）**：
  - 推荐在设置页选择 **Groq Whisper** 或 **硅基流动 SenseVoice**（国内可直连）并填入对应 API Key；
  - 也支持 OpenAI Whisper、自定义 OpenAI 兼容接口，或 Chrome 135+ 浏览器内置语音识别。

## 隐私说明

- 所有 API 密钥仅保存在当前浏览器本机的 `chrome.storage.local` 中，不参与 Chrome 账号同步，也不会上传到任何无关服务器。
- 仅当你开启对应翻译或语音识别功能时，待处理的文本或短语音会直接发送给你所选择的服务商官方接口。

## 作者与协议

- 作者：[@nnkk000023](https://github.com/nnkk000023)
- 开源协议：[MIT License](LICENSE)
