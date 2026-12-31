<h1 align="center">
  <img src="./docs/art/flight.svg" alt="Psyche DSH IM" width="100%">
</h1>

<p align="center">
  <strong>一张星图，一句追问，按原来的顺序抵达。</strong><br>
  <sub>腾讯官方 QQ 机器人 · DeepSeek Harness · 私聊与群聊</sub>
</p>
<p align="center">
  <a href="https://github.com/albumsean441-lang/psyche-dsh-im/releases/tag/v0.8.0"><img src="./docs/art/release.svg" height="26" alt="v0.8.0"></a>
  <a href="./package.json"><img src="./docs/art/runtime.svg" height="26" alt="Node.js 24+"></a>
  <a href="./LICENSE"><img src="./docs/art/license.svg" height="26" alt="AGPL-3.0-only"></a>
</p>
<p align="center">
  <a href="#快速开始">安装</a> · <a href="#一张图的旅程">图文</a> · <a href="#多模态与社会学习">多模态</a> · <a href="./docs/README.md">手册</a> · <a href="https://github.com/albumsean441-lang/psyche-core">PsycheCore ↗</a>
</p>

**Psyche DSH IM** 把 QQ 对话接到 DSH 的会话里。扫码或填写机器人凭证，通过 WebSocket 收消息，无需开放公网回调端口。你可以在工作台核对原消息、附件、发言人和每段回复的投递状态。
> **[0.8.0](./docs/README.md) · 需要时查一查**　可以按群设置[自主搜索](./docs/OPERATIONS.md#联网搜索与外部工具权限)，核对[工具效果与费用](./docs/OPERATIONS.md#工具学习与重复调用)，也能接收 WWS 的战绩图。


| 单独安装 IM | 搭配 [PsycheCore 0.11.0](https://github.com/albumsean441-lang/psyche-core) |
| --- | --- |
| QQ 收发、会话绑定、群名片、图片上下文、试运行和分段回执 | 增加群聊决策、长期记忆、逐轮静默、语义等待、插话试验与主动消息队列 |

## 快速开始

准备好 DSH 和满足宿主要求的 **Node.js 24+**。以下命令从 [npm](https://www.npmjs.com/package/dsh-companion-im) 下载固定版本。双插件联动时请把 Core 也装在同一个 Web 配置下。

```sh
npm pack dsh-companion-im@0.8.0
dsh plugin --profile web add ./dsh-companion-im-0.8.0.tgz
dsh --profile web
```

1. 登录 DSH，打开左侧 **伴侣 IM**，先开启 **全局试运行模式**。试运行仍可能调用模型。
2. 在 **QQ 扫码与机器人** 中用手机 QQ 授权，或填写测试机器人的 AppID 和 AppSecret。检查机器人卡片的连接状态。
3. 发一条测试私聊，打开对应会话右侧的 IM 面板，确认聊天对象、工具权限、回复内容与试运行标记。
4. 确认要向 QQ 发送后，再检查全局、机器人和会话的试运行开关及同步设置。群聊建议先选「仅响应 @」。

> [!WARNING]
> `state.json` 中的机器人凭证和自定义模型密钥以明文保存。主人私聊预设可能拥有终端、文件与网络工具。只绑定可信身份，避免使用通配符。请先看[身份、预设与备份](./docs/OPERATIONS.md)。

## 一张图的旅程

阿澄把星图发进群，随即追问「右边那颗是什么？」。小夏紧接着问「明天会下雨吗？」。

| 到达时间 | QQ 消息 | IM 处理 |
| --- | --- | --- |
| `20:45:00.000` | 阿澄 · 一张图片 | 记录到达时间，等待附件，给补充文字留出时间 |
| `20:45:00.420` | 阿澄 · 右边那颗是什么？ | 若仍在同一批且引用一致，图和问题一起交给助手 |
| `20:45:00.680` | 小夏 · 明天会下雨吗？ | 换人后另起一批。同群共用会话，保留各自的来源 |
| 回复途中 | 阿澄 · 等等，我圈一下 | 可能中断尚未发出的气泡。时间线保留已发段与中断结果 |

以上是示意时间。配套 Core 的默认设置下，单独一张图可等 **1.85 秒**，完整群问题通常等 **650 毫秒**，点名且完整时约 **350 毫秒**。这是合批等待，下载、模型推理和 QQ 发送还有各自的耗时。

[图片为什么没进上下文？](./docs/TRANSPORT.md#图片选择)　·　[生成了为什么没发出？](./docs/OPERATIONS.md#投递排查)　·　[如何读回执？](./docs/TRANSPORT.md#逐轮回执)

## 多模态与社会学习

| 功能 | 从哪里开始 | 需要注意 |
| --- | --- | --- |
| 识图与翻译 | [选择模型](./docs/MULTIMODAL.md#选择识图与翻译模型) | 可单独选择 DSH 模型或自定义接口。识图要求声明图片输入 |
| 表情库 | [手动上传、自动标注与逐群收图](./docs/MULTIMODAL.md#配置表情包) | 逐群收图默认关闭。通过筛选的表情可跨群复用 |
| 语音 | [独立 TTS 服务、语言和概率](./docs/MULTIMODAL.md#配置语音) | 支持文字加语音或仅语音。情绪标签取决于协议 |
| 群机器人 | [从群友示范中学习](./docs/QQ_BOT_RESEARCH.md) | 默认关闭。只读用途需人工审核和工具授权，群友明确请求后才尝试一次 |

**三条图片路径可以分别排查。** 聊天附图由当前会话模型读取，表情标注由识图配置处理，已配对的机器人回图还需单独逐群授权。回图分析不会把图片送进表情库。

## 技术文档

- **部署者**　[连接、同步和权限](./docs/OPERATIONS.md) · [如何安全地试调插话](./docs/OPERATIONS.md#群聊插话试验)
- **开发者**　[入站、合批与投递时序](./docs/TRANSPORT.md) · [HTTP 与 SSE](./docs/API.md) · [源码构建与联调](./docs/DEVELOPMENT.md)
- **适配者**　[Core 桥接契约](https://github.com/albumsean441-lang/psyche-core/blob/main/docs/COMPANION_BRIDGE_CONTRACT_V1.md) · [完整手册与版本变化](./docs/README.md)

## 许可证

本项目使用与 PsycheCore 一致的 [GNU AGPL v3.0 only](./LICENSE)（`AGPL-3.0-only`）。第三方依赖使用各自的许可。扫码组件 `@tencent-connect/qqbot-connector@1.2.0` 的包元数据标注为 `UNLICENSED`，由 npm 安装，仓库和插件包均不内嵌该组件源码。

<p align="center"><a href="https://github.com/albumsean441-lang/psyche-dsh-im/issues">反馈问题</a> · <a href="#快速开始">回到安装指南 ↑</a></p>
