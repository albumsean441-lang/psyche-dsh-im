[Psyche DSH IM](../README.md)　/　[手册](./README.md)　/　开发与联调

# 构建与联调

## 从源码构建

仓库包含可供 DSH 加载的 `lib/`。修改 `src/` 后，请重新构建。以下命令在 IM 仓库根目录执行。

```bash
npm ci
npm run build
npm test
npm pack
```

也可通过 `dsh plugin --profile web add ./dsh-companion-im-0.8.0.tgz` 安装本地构建包。

### 联调测试

`npm test` 可独立运行。跨仓库测试会加载 Core 的 `lib/index.js`，使用临时 SQLite、模拟 DSH 会话和模拟 QQ 传输，无需机器人凭证。默认在同级目录 `../dsh-companion-lab` 查找 Core。若使用其他路径，请把环境变量 `PSYCHE_CORE_DIR` 指向 Core 仓库根目录。

```bash
git clone --branch v0.11.0 https://github.com/albumsean441-lang/psyche-core.git ../dsh-companion-lab
npm run test:integration
```

若已存在同级 Core，只需构建该仓库再运行联调命令。`node --test` 依赖当前 Node 的 TypeScript 支持，版本下限见 [package.json](../package.json)。修改宿主或面板后要一起提交对应 `lib` 产物，否则从仓库安装可能得到上次的实现。

## 代码与测试对应表

| 改动位置 | 重点验证 | 对应用例 |
| --- | --- | --- |
| [QQ 适配器](../src/transports/qq-official.ts) | 下载阻塞、跨群并行、晚到附件、停止连接 | [顺序](../test/inbound-order.test.ts) · [传输](../test/qq-transport.test.ts) |
| [会话中心](../src/hub/session-hub.ts) | 换人、引用、静默、旧轮结束、分段中断和被动额度 | [单元](../test/session-hub.test.ts) · [双插件](../test/session-hub.integration.ts) |
| [选图](../src/hub/prompt-media.ts) | 本人图片、他人图片、找不到的引用、附件上限 | [选图测试](../test/prompt-media.test.ts) |
| [模型接入](../src/hub/dsh-models.ts) | 模型能力、配置变更、媒体失败与语音降级 | [DSH](../test/dsh-models.test.ts) · [多模态](../test/multimodal.test.ts) |
| [社会学习](../src/social.ts) | 身份不完整、观察权限、只读审核与单次触发 | [群机器人](../test/social.test.ts) |
| [宿主准入](../src/route-admission.ts) | 未登录、旧版准入和缺少服务 | [鉴权](../test/route-admission.test.ts) · [事件](../test/http-sse.test.ts) |

## 最小验收

1. 先运行 `npm pack --dry-run` 检查发行清单。IM 包包含编译输出、图标、语言文件、安装补丁和两份专项指南。完整手册在仓库的 `docs/` 下。
2. 使用新建的 `DSH_HOME`。第一次只安装 IM，确认健康接口可用、桥接为空时能显示工作台。第二次在同一测试配置下加 Core，重启后检查两边版本与 `bridgeConnected`。
3. 在模拟传输中让 A 先发图再补字，让 B 换话题。断言 A 的图文没有被 B 的问题取代。把第一张下载延后，并让另一群先返回，验证群间互不阻塞。
4. 用两段回复验证完整投递、发出首段后中断和旧轮结束晚到三条分支。确认试运行不计真实送达，重复计划只结算一次。
5. 确认未登录的健康、SSE、素材与管理路由受保护。联调时不要给模拟器真实机器人密钥。

提 Issue 请附宿主、Node、IM 与 Core 版本，最小事件顺序、投递模式和结果码。用 A、B、群甲替换成员和聊天 ID。不要附 `state.json`、完整事件、媒体下载链接或凭证。
