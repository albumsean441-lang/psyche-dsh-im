# Psyche DSH IM

把腾讯官方 QQ 机器人接入 DeepSeek Harness（DSH），在同一会话中收发 QQ 消息、查看分段回执和管理主动消息。插件包名为 `dsh-companion-im`，当前版本为 **0.1.5 开发预览版**。

群聊只合并同一位发言人的连续消息。切换发言人或引用不同消息时，按顺序分别提交，文字、图片、提及和发言人身份各自保留。同一群仍使用同一个会话和插话预算。

- **从 QQ 进入 DSH**　通过官方 WebSocket 连接接收私聊、群聊、引用和附件。支持扫码接入和手动填写机器人凭证，无需对外开放 QQ 回调端口。
- **从 DSH 发往 QQ**　在会话右侧查看气泡时间线、同步开关和投递状态。可以人工直发、交给助手回复，或模拟入站。主工作台提供机器人管理、OpenID 别名和表情库。
- **与 [PsycheCore](https://github.com/albumsean441-lang/psyche-core) 联动**　Core 负责群聊回复判断、记忆、情绪状态和分段规划。IM 负责渠道投递、插话中断、回执和主动消息队列（Outbox）的实际发送。接口见 [CompanionBridgeContract v1](https://github.com/albumsean441-lang/psyche-core/blob/main/docs/COMPANION_BRIDGE_CONTRACT_V1.md)。

## 0.1.5 与 DSH 兼容性

这一版更新了中英文插件说明，统一了 DSH 与宿主依赖的版本范围，明确接受 `0.2.2-rc.5` 和 `0.3.0-rc.2`。0.3.0 正式版在声明范围内，当前实测的是候选版。

## 群聊消息归属

推荐配合 PsycheCore 0.4.1。同一人先发普通问题，紧接着单独 @ 其他人时，IM 会取消还没发出的对应候选。不会取消原本点名机器人或带引用的请求。无法识别作者的群消息独立处理，群号不会充当个人身份。

## 群聊图片上下文

群里先发图、稍后再问时，IM 会在下一轮实际进入助手的消息里补上近期图片。群聊发言限制保持不变，跳过回复时不会单独调用模型读图。

- 明确追问「我刚发的那张图」时，在同一群的近期缓存中优先找这位发言人的图片。若本人图片缺失，提示重新上传或引用。询问大家的图片仍可跨成员比较。
- 优先附上本条消息和 QQ 引用里的图。引用只有序号时，在同一会话、同一绑定的最近 40 条记录中按 QQ 消息序号匹配。找不到对应图片时，不拿其他图片替代。
- 普通群聊从上次回复后的最近 12 条未回复消息里，选取 10 分钟内最多 3 张缓存图，标明发言者和图号。明确追问「上一张图」时，也可以找到上次回复之前的近期图片。仅 @ 其他成员的图片不自动带入。
- 每轮最多 4 张，单张原始文件最多 20 MiB，合计最多 24 MiB，同时遵守 DSH 更低的限额。通过 DSH 附件服务逐张校验和压缩，重复图片共用一个附件。无法读取的图片会标明「图片未载入」，不会向模型传递临时下载链接。识图需要支持图片输入的模型。

## 群聊插话试验

搭配 PsycheCore 0.3.1，在 IM 工作台选择已绑定的群聊，打开右侧「群聊插话规则 → 查看与试调」。可以只对当前会话生效，也可以应用到整个群。设置插话阈值、每日上限和最短间隔，预览后选择试用 1、6 或 24 小时。随时可撤销，到期后恢复继承。会话试验优先，同群共用插话计数，UTC 零点重置。

预览仅统计 Core 留有决策评分的跳过记录能否跨过新阈值。其他限制仍然生效，包括机器人仅响应 @ 的策略。试运行和本地显示不会计入真实 QQ 送达。自动调整默认关闭，需 Core 处于 `auto` 模式并在单次试验中另行选择。

## 安装与接入

支持 DSH 0.2 系列，并从 `0.3.0-rc.2` 起适配 0.3.0。使用该候选版时，Node.js 需满足 `^24.22.3 || >=26.13.1`。建议在独立的测试用 `DSH_HOME` 下操作。完整联动需要两个插件在同一个 DSH 实例中运行。

```bash
dsh plugin --profile web add github:albumsean441-lang/psyche-core
dsh plugin --profile web add github:albumsean441-lang/psyche-dsh-im
dsh --profile web
```

1. 登录 DSH Web，打开左侧「伴侣 IM」，检查 PsycheCore 状态。若显示未挂载，请确认已安装包含桥接 v1 的 Core。旧版同名包可能没有桥接接口。
2. 在设置中开启「全局试运行模式」，再到「QQ 扫码与机器人」用手机 QQ 授权，或填写测试机器人的 AppID 与 AppSecret 并启动连接。扫码成功后插件会自动连接，扫码账号的 OpenID 可被设为主人。
3. 从 QQ 发一条私聊。打开对应 DSH 会话的右侧 IM 面板，核对聊天对象、权限和发送回执。试运行会保留本地记录，仍可能调用模型。
4. 确认无误后再退出试运行。若单个会话仍在试运行，请在工作台检查该会话和机器人的试运行开关。群聊可选择仅响应 @ 或允许 Core 判断是否插话。

在已登录的 DSH 同源页面访问 `/api/companion-im/health`。其中 `bridgeConnected` 表示 Core 桥接是否可用。QQ 连接状态请在机器人卡片中查看。

## 数据与权限

- **主人私聊**采用 `companion-owner-private`，包含终端、文件和网络工具。仅填写可信用户的 OpenID。将主人设为 `*` 会让所有私聊用户获得主人权限。请同时检查别名库中的主人标记。
- **自动创建的群聊与其他私聊**采用 `companion-social`，默认不加载上述本机工具。手动绑定已有 DSH 会话前，请先核对该会话的工具权限。
- **凭证以明文保存在服务器上**。默认数据目录为 `$DSH_HOME/companion-im/`，其中 `state.json` 包含 AppSecret 和绑定信息，`timelines/`、`media/` 和 `stickers/` 保存消息与附件。限制数据目录和备份的访问权限，分享日志或报错前移除凭证、OpenID、二维码和聊天内容。
- HTTP 和 SSE 路由使用 DSH 的登录鉴权。只向可信管理者开放 DSH Web。单独运行 IM 时，Core 的入站门控、认知快照和 Outbox 不可用。

## 从源码构建

仓库包含可供 DSH 加载的 `lib/`。修改 `src/` 后，请重新构建。以下命令在 IM 仓库根目录执行。

```bash
npm ci
npm run build
npm test
npm pack
```

也可通过 `dsh plugin --profile web add ./dsh-companion-im-0.1.5.tgz` 安装本地构建包。

### 联调测试

`npm test` 可独立运行。跨仓库测试会加载 Core 的 `lib/index.js`，使用临时 SQLite、模拟 DSH 会话和模拟 QQ 传输，无需机器人凭证。默认在同级目录 `../dsh-companion-lab` 查找 Core。若使用其他路径，请把环境变量 `PSYCHE_CORE_DIR` 指向 Core 仓库根目录。

```bash
git clone https://github.com/albumsean441-lang/psyche-core.git ../dsh-companion-lab
npm run test:integration
```

## 许可证

本项目使用与 PsycheCore 一致的 [GNU AGPL v3.0 only](./LICENSE)（`AGPL-3.0-only`）。第三方依赖使用各自的许可。扫码组件 `@tencent-connect/qqbot-connector@1.2.0` 的包元数据标注为 `UNLICENSED`，由 npm 安装，仓库和插件包均不内嵌该组件源码。
