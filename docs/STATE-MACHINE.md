# 状态机与对账不变量

> 阶段 2 中 `WorkbenchService` 仍是这套状态机的唯一执行者：对话卡片读取 `dock` 快照，按钮只调用 `reprice/dock-dismiss/reconcile/download/claim-open/claim-source-preview` 或本地填充输入框；付费仍走 `tripo_wb_submit` 的原生审批。一次任务只有一个 `taskId` 卡；后台 tick 不产生聊天工具调用，也不创建新卡。

## Quote（报价 / 一次提交尝试）

| 状态 | 含义 | 可否再 submit 同一 quote |
| --- | --- | --- |
| `estimated` | 免费 dry-run 有效；费用为 `estimated`（数值）、`free`（0）或 `unknown`（CLI 未返回数值）；未创建任务 | 仅当未过期、精确批准、余额/账户通过；`unknown` 不按 0 比较余额，但余额必须 > 0 |
| `expired` | 估价超过 `expiresAt` | 否；重新 quote |
| `submitting` | 已持久化提交意图与 usage 基线，CLI 调用中 | 否；若进程中断，用 reconcile |
| `accepted` | 已取得真实 `task_id` | 否；后续只查询/下载 |
| `rejected` | 服务端/CLI 明确拒绝（策略、认证、余额、输入等） | 否；原因为终态 |
| `uncertain` | 可能已受理也可能没有：网络/超时/退出0无ID/未分类异常 | 否；只允许 reconcile |
| `failed` | 本地执行环境明确失败（如 CLI 不存在），未受理 | 否；修复环境后重新 quote |

不变量：

- 批准令牌 `--approve` 必须等于 `quoteId`，且 quote 必须仍是 `estimated`。
- 提交前保存 `attempt.startedAt` 与 `attempt.baselineTaskIds`；`submitting` 在任何外部付费调用之前落盘。
- `accepted` 的唯一依据是本次 CLI 输出包含合法 UUID `task_id`（兼容 `task_id`、`primary.task_id`、`results[0].task_id`）。退出码 0 本身不够。
- 确定性拒绝不产生 task 记录；`unknown` 从不映射为成功。
- `uncertain` 只通过 account `usage` 对账恢复：排除基线已有 ID、匹配预期任务类型与时间窗，恰好一个新任务才认领。零个继续等，多个报歧义。
- `operation` 为 `generate`（默认）或 `texture/convert/decimate/uv/rig-check/rig/retarget/segment/complete/smartsegment`。`retarget` 来源必须是 `succeeded` 且类型为 `animate_rig` 的任务，`complete` 来源必须是 `succeeded` 且类型为 `mesh_segmentation` 的任务；其余处理操作需要来源 `succeeded` 且已下载模型，`smartsegment` 额外要求来源有有效 GLB。`taskType` 取 dry-run 最后一步；`smartsegment` 没有 dry-run，`taskType` 由 Host 依 model 管线确定为 `smartsegment_model`。登录后的自动重估价保留操作、来源与参数。
- `rig-check` 是官方文档标为免费的诊断，报价记为 `costKind:"free"`、`estimatedCredits:0`，使用 `make --then rig-check --dry-run` 计划，但直接命令 `anim check` 不支持 dry-run；提交仍走 native approval。成功后只同步 `task.diagnostics = {riggable, rigType}`，不下载产物。
- `rig` 必填 `rigType`；未显式指定 `model` 时按体型解析 v2.5/v3.0 并写入报价，`spec` 仅支持 biped 且部分规范要求 v3.0，`v1.0` 仅 biped。`rig` 费用不预估，按 `unknown` 流程。
- `retarget` 仅接受 `animate_rig` 来源和任务 ID，不接受文件路径；`animations` 必须为 1–5 个唯一的 `preset:…`。报价会逐个动画跑 dry-run 再合并，实际只提交一次 `anim retarget`；费用 `unknown`，官方说明按动画数量计费。
- `segment` 从模型文件报价，参数只开放 `granularity` 与 `splitByConnectivity`；计划用 `make --then segment … --dry-run`，提交执行一次 `mesh segment`，费用通常为 `unknown`。`complete` 只接受 `mesh_segmentation` 来源任务，计划用 `make <segmentTaskId> --then complete … --dry-run`，提交执行一次 `mesh complete`，费用 `unknown`。
- `smartsegment` 当前只支持 `seg_type=model` 且必须 GLB；它没有 dry-run，报价不会调用 `mesh smartsegment`。Host 本地验证来源 GLB/参数，`costKind:"estimated"`、`estimatedCredits:55`、`costSource:"official-docs"`，审批明确写“官方文档列价、没有 dry-run、实际以任务结算为准”。提交执行一次 `mesh smartsegment <source GLB> --seg-type model`。成功后从 provider output 保存 `task.diagnostics = { parts, innerSegTaskId, innerModelTaskId }`，并下载分件 GLB 与 PNG mask。

## Task（已受理任务）

服务端原始状态 → 规范化状态：

| provider | workbench |
| --- | --- |
| `queued` | `queued` |
| `running` | `running` |
| `success` | `succeeded` |
| `failed` | `failed` |
| `cancelled` / `canceled` | `cancelled` |
| 其他 | `unknown` |

- `sync/status` 是唯一更新进度/最终状态的路径；每个任务只有一份 `status/progress`。
- 成功时保存 `actualCredits = provider credits_consumed`，并回写关联 quote。
- 只有 `succeeded` 可调用 download；下载失败不会将任务改回失败，也不会触发重新生成。
- Artifact 校验：生成任务必须存在有效 GLB（magic `glTF`）；处理/绑定/动画/网格操作的 `primaryPath` 可为 GLB/GLTF/FBX/OBJ/STL/USDZ/3MF，`modelPath` 只在存在通过 magic 校验的 GLB 时写入。`segment`/`complete` 通常输出 GLB；`smartsegment` 通常 `primaryPath=seg_model.glb`、`previewPath=mask.png`，mask 与 GLB 都进入 `files`。`rig-check` 是诊断任务，不下载产物，显式调用 download 会得到 `NO_ARTIFACTS`。预览/图像按 magic bytes 检实际 MIME；错误命名只复制正确扩展别名，不破坏原文件。

## 后续 UI 如何复用

阶段 2 不改变上述状态机，只增加：

- Host 工具：把 `quote/submit/reconcile/sync/download` 包成 DSH 工具；审批前不可调用 submit；
- 单一任务投影：以 `taskId` 为 key 更新同一卡片；原始账本是唯一真源；
- 费用确认首屏：读 `costKind/estimatedCredits/costSource/balanceAtQuote`；`unknown` 明确显示未预估，不显示 0 或 `null`；`rig-check` 的免费来自官方免费策略，卡片显示“免费”；`smartsegment` 显示 55 积分并明确说明来自官方文档列价且该命令没有 dry-run；两者原生审批仍要求允许一次；
- 可选 SSE/节流轮询：调用同一 `sync` 方法，成功后停止计时器；
- 登录与多账户：另行设计，不混入本状态机。

## 阶段 2 UI 投影约定

- 卡片注册在 `conversation.input.dock`（输入框上方的会话级常驻槽），不再注册 `tool.call.toolview`。因此回合计过程折叠不会藏掉卡片；`quote.sessionId` 把它限定在原会话。
- 客户端轮询 `GET /plugin-tripo-wb/dock?sessionId=…`，同一张 `TripoDock` 覆盖 estimated → 原生审批 → submitting → accepted → queued/running → succeeded/failed/cancelled 以及 uncertain；hooks 无条件调用，组件身份不随状态改变。
- 只有 `succeeded && artifacts.modelPath` 才能 `claim-open`；Host 原子写入 `autoOpenedAt`，同一 task 只自动激活右侧查看器一次。非 GLB 产物不认领查看器。成功卡片随后收起为单行，只保留 DSH 风格 `desktopFiles` 打开控件（路径为 `primaryPath`）和关闭按钮；自动打开失败才展开错误与重试。
- 新报价默认展开；生成报价的模型分段选择、贴图/PBR 开关调用 `reprice` 免费生成新报价并使旧报价过期；模型行下方显示当前模型的官方特点小字，头部左侧为 Tripo 品牌图标。处理操作卡显示操作、来源任务与只读参数，不提供生成专用编辑。卡片底部“确认”用 `inputActions.setDraft()` 写入 `prompt + 【模型：…｜贴图：…｜PBR：…｜报价ID：uuid】` 或 `【操作：…｜参数…｜来源任务：…｜报价ID：uuid】` 并收起，不发送、不扣费。付费授权必须在 `tripo_wb_submit` 中由用户点击 DSH 原生审批的“允许一次”；`unknown` 的审批明确说明未返回估价及实际结算方式。旧 HTTP `approve` 动作返回 403。
- 来源模型预览是纯展示状态：`publicQuote` 在原任务 `succeeded && artifacts.modelPath` 时给出 `sourcePreviewTaskId`；客户端对第一张 `estimated` 操作报价调用一次 `claim-source-preview`，Host 只写 `quote.sourcePreviewOpenedAt` 并返回来源 `taskId`，不会创建任务、下载、审批或改变费用。同一 quote 不会重复自动打开；`reprice` 产生的新 quote 会重新获得一次预览。成功后 `claim-open` 仍会把右侧切到新任务结果；来源没有有效 GLB 时不会请求查看器，并在卡片提示原因。
- 卡片控件复用 DSH 的 `@deepseek-ai/dsh-client-ui-primitives/client` 共享基线：`SegmentedControl` 选模型、`Switch` 控贴图/PBR、`Button` 作为确认和次动作；确认按钮为黑色 primary 变体。不新增 npm 依赖，也不再加自定义开关/选择控件。
- 未登录时 quote 仍可为 `estimated`，但带 `needsLogin:true`，字段 `region/profile/keyMasked/balanceAtQuote` 为空；`validateSubmit` 以 `LOGIN_REQUIRED` 阻断。卡片显示站点选择与 `login-start` → 用户浏览器授权 → `login-complete`；成功后调用 `reprice` 生成带账户的新报价并作废旧预估，仍需用户再次确认。
- `dock-dismiss` 只隐藏该会话当前最新的报价并且持久化；旧报价不会因此重新出现。`rejected` / `uncertain` 卡不提供重交，`uncertain` 可立即核对且 Host 也会退避对账。
- `rig-check` 成功没有文件产物：`needsDownload` 返回 false，卡片展示“可绑定/不可绑定 + 推荐体型”，不进入“正在保存”状态，也不会让 `activeWork` 永远为真。`rig`/`retarget` 的产物按 `primaryPath` 打开；只有有效 GLB 自动进入右侧查看器。原生审批会附带操作参数摘要（例如 rig 体型/model、retarget 动画列表/数量）。
- `smartsegment` 成功有 GLB 与 mask：`needsDownload` 在成功且尚未下载时为 true，后台自动下载后停止；卡片完成后徽标显示分件数量并可悬停看到分件名，`tripo_wb_status` 文本也显示 `分件：…`。它的 GLB 会进入右侧查看器。`segment`/`complete` 成功同样进入现有 GLB 查看器。
