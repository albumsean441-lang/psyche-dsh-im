[Psyche DSH IM](../README.md)　/　[手册](./README.md)　/　接口参考

# 同源 HTTP 与事件流

前缀为 `/api/companion-im`。以下路径都相对这个前缀。使用已登录的 DSH Web 同源连接。IM 使用[宿主准入](../src/route-admission.ts)，拒绝时可能收到 401、403，准入服务不可用时返回 503。这里不使用独立 Core 端口的业务令牌。

## 先做只读检查

在已登录的 DSH 页面开发者控制台中运行。只显示版本、计数和桥接情况，避免把初始化数据、身份或消息复制到公开 Issue。

```js
const response = await fetch('/api/companion-im/health', { cache: 'no-store' })
if (!response.ok) throw new Error(String(response.status))
const { version, bridgeConnected, bridgeVersion, botsCount, bindingsCount } = await response.json()
console.table({ version, bridgeConnected, bridgeVersion, botsCount, bindingsCount })
```

`version` 来自 IM，`bridgeVersion` 来自当前 Core。`bridgeConnected` 只能证明进程内桥接可见。生产环境还要查机器人卡片。

## 搜索和工具学习

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| GET / PATCH | `/search` | 查看或修改搜索模式、额度、过滤规则、会话列表。修改时带上当前 `revision`，发生 409 时重新读取并核对会话。 |
| GET / PATCH | `/tool-learning?key=…` | 读取绑定的入口、统计和排序。修改按请求体里的绑定与版本校验，支持反馈、费用、用途关联与暂停。 |

这些路由只管理配置和统计。搜索与工具执行走 DSH 权限检查，战绩图仅接受当前工具在进程内提交的回执请求。详见[运行指南](./OPERATIONS.md#联网搜索与外部工具权限)。

## 会话与机器人

| 方法 | 路径 | 参数和影响 |
| --- | --- | --- |
| GET | `/`、`/health` | 健康、插件版本、桥接、机器人、绑定、SSE 客户端计数 |
| GET | `/bootstrap` | 工作台初始数据，包含管理信息 |
| GET | `/sessions` | `sessions[]` 含绑定、公开机器人字段和最近一项 |
| GET | `/session?sessionId=…` | 当前会话详情。查询参数使用 URL 编码 |
| POST | `/session/bind` | `sessionId`、`botId`、`chatId` 必填。群聊显式传 `conversationType: "group"`，可附 `title`、`syncEnabled`、`dryRun` |
| PATCH | `/binding` | 按 `bindingKey` 改同步、试运行或标题。无目标返回 404 |
| POST | `/binding/reset` | 按 `bindingKey` 重置，通过工作台先确认所选会话 |
| POST | `/session/group-trial` | 仅限已绑定群和支持试验的 Core。使用 JSON，拒绝跨站请求。由工作台传 `action`、`layer`、`rule`、`hours`、`token`、`revision` 和 `adaptive` |
| POST | `/session/send` | 必填 `sessionId`。发送模式见下表。支持 `text`、`stickerId` 或 `imageBase64` 和 `imageName` |
| GET / POST | `/bots` | 列出公开配置或保存机器人。更新携带 `botId`，留空的 AppSecret 可沿用已保存值 |
| PATCH / DELETE | `/bots/:botId` | 修改或删除指定机器人，操作前核对已有绑定 |
| POST | `/bots/:botId/start`、`/bots/:botId/stop` | 连接或停止实时传输 |
| POST / GET / POST | `/qq/qr/start`、`/qq/qr/status`、`/qq/qr/cancel` | 依次为启动、查询与取消扫码。二维码和授权状态只给可信管理员 |
| POST / DELETE | `/aliases` | 保存需要 `externalId` 和 `nickname`。`isOwner` 影响权限。删除按查询参数 `key` |
| PATCH | `/settings` | `globalEnabled`、`globalDryRun`、`defaultSyncDshToQq`。多模态新配置应走专门入口 |

### 三个发送入口

| `mode` | 路径 | 副作用 |
| --- | --- | --- |
| `to_agent` | 默认交给会话助手，未知模式也会落到此分支 | 可能调用模型，`deliverToQq` 覆盖本次同步意图 |
| `direct_qq` | 手工构造分段发给绑定对象 | 不经过普通助手决策。需单独检查试运行，不能靠关闭会话同步防止手工发送 |
| `simulate_inbound` | 构造入站，支持 `simulateSenderId`、`simulateSenderName`、`simulateDirectMentioned` | 立即进入处理流程，绕过普通入口的全局开关检查。模拟不代表离线，请在隔离环境验证 |

## 多模态、社会学习与主动消息

| 方法 | 路径 | 参数和影响 |
| --- | --- | --- |
| GET / PATCH | `/multimodal` | 返回公开配置、模型目录、统计。更新会核对 QQ 群绑定和模型声明，取消在途媒体请求再保存 |
| GET / PATCH | `/social` | 读取观察状态或提交审核操作。详见[示范与调用约束](./QQ_BOT_RESEARCH.md) |
| POST | `/stickers` | `dataBase64` 与可选 `tags` 或 `tag` |
| POST | `/stickers/:id/suggest` | 调用识图服务生成建议标签，可能发生模型费用 |
| PATCH / DELETE | `/stickers/:id` | 修改素材或从库中删除 |
| GET | `/assets/media/:id`、`/assets/stickers/:id` | 已认证的资源请求，找不到返回 404 |
| POST | `/outbox/enqueue` | 需要 Core。`text` 必填，优先使用显式 `audienceId`，否则从会话绑定导出。`flushNow` 默认触发刷新 |
| POST | `/outbox/flush` | 尝试投送到期队列项，可能影响多个会话 |
| POST | `/outbox/withdraw` | 传 `messageId` 撤回队列项。无法撤销已发到 QQ 的消息 |

**`flushNow: false` 仅跳过这次立即刷新。** 后台仍可能处理队列。请勿把入队当成创建待审草稿，也不要在请求超时后直接重复提交。

## SSE

`GET /events` 支持 `sessionId` 过滤。连接建立时发送 `connected`，默认每 20 秒心跳。按事件名监听，连接中断后重新读取会话快照。事件只用于刷新，业务记录以时间线为准。

```js
const stream = new EventSource('/api/companion-im/events')
for (const name of ['connected', 'bot_status', 'timeline_entry', 'timeline_updated']) {
  stream.addEventListener(name, () => console.info(name))
}
// 离开页面或完成检查后调用 stream.close()
```

`timeline_entry` 表示新条目，`timeline_updated` 表示已有条目的变化。还可监听 `binding_updated`、`aliases_updated`、`qr_status`、`stickers_updated`、`settings_updated` 与 `outbox_updated`。代理需允许流式响应并避免缓冲。会话过滤不能代替访问控制。

[路由实现](../src/api/http-routes.ts) · [SSE 总线](../src/hub/sse-bus.ts) · [接口测试](../test/http-sse.test.ts) · [开发指南 →](./DEVELOPMENT.md)
