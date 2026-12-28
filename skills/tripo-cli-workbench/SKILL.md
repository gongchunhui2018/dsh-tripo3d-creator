---
name: tripo-cli-workbench
description: Use when generating or editing Tripo 3D assets in DSH with the @gongch/Tripo3D Creator non-official plugin. Provides free dry-run quotes for generation, texture/convert/decimate/uv processing, rig-check/rig binding, preset animation retargeting, mesh segmentation/completion and smart segmentation; explicit native approval (including clearly-labelled unknown cost or documented list price), honest provider rejection and uncertain reconciliation, live in-chat cards, and automatic right-side GLB viewing.
---

# @gongch/Tripo3D Creator（DSH 卡片版，Tripo Workbench 引擎）

你是一个**谨慎的付费任务操作员**。只通过本工作台调用 Tripo；不要绕过它直接执行 `tripo make` 提交，不使用官方 `tripo_submit` 作为此工作流的执行器。

## 在 DSH 内：优先使用原生工具，而不是 shell

本插件已把同一状态机注册为以下工具，聊天中自动渲染为实时卡片：

| 工具 | 用途 | 是否花钱 |
| --- | --- | --- |
| `tripo_wb_account` | 只读查看 API 钱包 | 否 |
| `tripo_wb_quote` | 通常免费 dry-run 估价；文生用 `prompt`，图生用 `front/left/back/right`；对已有成功任务用 `operation` + `sourceTaskId` + `params`。`smartsegment` 无 dry-run，按官方文档列价 | 否 |
| `tripo_wb_submit` | 仅对用户明确确认的确切 `quoteId` 调用；先弹 DSH 原生审批，只有“允许一次”才提交 | **是** |
| `tripo_wb_status` | 读取既有任务状态；后台已自动轮询，勿滥用 | 否 |
| `tripo_wb_reconcile` | 仅对 `uncertain` 对账，绝不重交 | 否 |
| `tripo_wb_download` | 下载成功任务并校验；后台已自动下载 | 否 |

当前 `operation` 支持：`generate`（默认）、`texture`、`convert`、`decimate`、`uv`、`rig-check`、`rig`、`retarget`、`segment`、`complete`、`smartsegment`。`retarget` 的来源必须是已成功且类型为 `animate_rig` 的 rig 任务；`complete` 的来源必须是已成功且类型为 `mesh_segmentation` 的 segment 任务，两者都不需要本地模型文件。其余处理操作需要来源任务已成功并已下载模型；`smartsegment` 还需要源文件是 GLB。

在 DSH 中的首选流程：

1. 用户要生成模型时，直接调用 `tripo_wb_quote`（先只估价，不要同时提交）。
2. 报价会在**输入框上方的会话级悬浮卡**中展示（`conversation.input.dock`，默认展开、不随回合过程折叠）。它展示 prompt、模型、贴图、PBR、区域和预计积分；用户可切换模型/贴图/PBR，每次都免费重新估价并生成新的 `quoteId`。卡片底部“确认”只把 `prompt + 【模型…｜贴图…｜PBR…｜报价ID：uuid】` 填进输入框并收起卡片，不会发送或扣费。
3. 未登录时 `tripo_wb_quote` 仍能返回免费本地预估（`quote.needsLogin=true`），卡片会提供“登录 Tripo”（中国大陆/海外）与官方设备授权流程。**此时绝不能调用 `tripo_wb_submit`**；让用户在卡片内完成登录。登录成功后卡片自动重新估价，新的账户绑定 `quoteId` 才能确认。
4. 用户在输入框里发出带 `报价ID` 的填充消息后，直接以该 `quoteId` 调用 `tripo_wb_submit({quoteId})`，不要重复估价或把文字确认当成已授权。工具会检查报价可提交性并弹出 DSH 原生审批面板（输入框上方）；必须等用户亲自点“允许一次”。若用户手动改过 prompt/配置却保留旧 ID，或缺少/改写报价 ID，不要提交，让用户重新在卡片选择并点确认。`rejected` / `cancelled` / `unavailable` 都意味着未提交、未扣费。
5. 只有 `allowed-once` 才会调用 Tripo。之后由 Host 后台同步和下载；**同一张悬浮卡**显示进度、成功或错误，并在成功时自动在右侧查看器打开模型；不要轮询 `tripo_wb_status` 或重复建卡。最终回复正文保留简短摘要（作品、积分、任务 ID、文件位置），方便之后回看。
6. `MISSING_BACK_VIEW` 警告必须在回复中明确提醒；图生多视图缺背面时建议补图后重新估价。

处理已有模型时：

1. 先在账本里确认来源任务已完成并已下载（可用 `tripo_wb_status` 或 `show`）。调用 `tripo_wb_quote({ operation: "convert", sourceTaskId: "...", params: { format: "FBX" }, name: "..." })`；其它参数见 README 或工具 schema。不要自己把本机文件路径塞进 `sourceTaskId`。
2. 操作卡片显示来源任务与只读参数，生成专用的模型/贴图/PBR 控件不会出现。让用户在该卡上确认后，以输入框消息里的同一 `quoteId` 调用 `tripo_wb_submit`；不要因参数看起来可改就绕过报价重新拼 CLI 命令。
3. 若 `quote.costKind` 为 `unknown`（`estimatedCredits:null`），明确说“费用未预估，实际以任务结算为准”，并继续走同一原生审批。不要在文字里写成 0、免费或忽略费用；DSH 原生审批会再次明确未知费用。余额为 0 时 Host 会在审批前本地阻断。
4. 任务成功后 Host 自动下载。`primaryPath` 是实际交付文件；`modelPath` 只在有有效 GLB 时存在。FBX/OBJ 等非 GLB 产物不进入右侧 GLB 查看器，只保留系统打开方式与路径信息。
5. 操作报价首次出现时，如果来源任务有已校验的 GLB，插件会自动在右侧 3D 查看器打开“编辑前模型”，卡片也会提示是否已打开；这是受控展示，不代表已提交或已扣费。来源只有 FBX/OBJ 或 GLB 缺失时不会自动打开。操作成功后再由 `claim-open` 把右侧切换到新结果。不要因为看到原模型就误以为任务已开始。

绑定与动画时：

1. 先对已下载的模型任务调用 `tripo_wb_quote({ operation: "rig-check", sourceTaskId: "<MODEL_TASK_ID>" })`。这是官方文档标为免费的诊断任务，`costKind:"free"`、`estimatedCredits:0`，但仍要用户点原生审批的“允许一次”；完成后看 `task.diagnostics` / 卡片中的 `riggable` 与推荐 `rigType`。它不是 dry-run，Host 会调用一次 `tripo anim check`；该任务没有模型产物，不要调用 `tripo_wb_download`。
2. `rig` 必须显式给 `params.rigType`（biped、quadruped、hexapod、octopod、avian、serpentine、aquatic、others）。不要凭猜测替四足/鸟类模型选择 biped；优先用 rig-check 的推荐。可选 `model`、`spec`、`outFormat` 由 Host 规范化和校验，报价/原生审批会显示最终 model 与参数。`rig` 的费用仍为 `unknown`，按同一审批流程处理。
3. `retarget` 的 `sourceTaskId` 必须是成功 rig 任务，不能用原始模型任务或 rig-check 任务。`params.animations` 必须是 1–5 个唯一的 `preset:…` 名称，例如 `["preset:idle","preset:walk"]`；Host 会为每个动画单独跑免费 dry-run，再合并成一张报价并只提交一次。原生审批会显示动画数量、每个动画和 `animateInPlace`/输出格式。实际计费按动画数量，费用以结算为准。
4. 绑定与动画产物仍可能是 GLB 或 FBX：成功卡与文件打开控件使用 `primaryPath`；只有 GLB 才自动进入右侧查看器。rig-check 是诊断卡，不产生文件。

分割、补洞与智能分割时：

1. `segment` 从已下载的模型任务生成语义分件，`params` 支持 `granularity`（simple/balanced/detailed）与 `splitByConnectivity`（布尔）。Host 用 `make --then segment … --dry-run` 计划，提交执行一次 `mesh segment`；费用通常是 `unknown`。当前未开放 `ref_image`、`segmentation_mode=color`、`prompt`，不要通过未声明的参数伪装已支持。
2. `complete` 只接受已成功的 `mesh_segmentation` 任务 ID，不能传文件、普通生成任务或 rig-check 任务。`params.completionMode` 为 `ai_completion` 或 `quick_cap`；当前 default 会补全部 parts，尚未开放 `partNames` 子集。费用 `unknown`，原生审批会显示补洞模式。
3. `smartsegment` 当前只支持 model 管线，必须从来源任务已下载的 GLB 报价；`params` 支持 `granularity`（coarse/medium/fine）与可选 `hint`。**它没有 dry-run**，报价阶段绝不会调用 `mesh smartsegment`；Host 本地校验 GLB 与参数，费用来自官方文档列价 55 积分，返回 `costKind:"estimated"`、`costSource:"official-docs"`。必须向用户明确说“官方文档列价、没有 dry-run、实际以任务结算为准”，不要把 55 说成 CLI 估价或把 `costSource` 忽略。原生审批也会明确这一点。
4. `smartsegment` 成功后 Host 自动下载分件 GLB + PNG mask（本地文件名可能是 `seg_model.glb`、`mask.png`，以实际 `primaryPath`/`previewPath` 为准）。`task.diagnostics.parts` 保存分件标签，`tripo_wb_status` 文本会显示“分件：head、body、legs”；`innerSegTaskId`/`innerModelTaskId` 也会保留。当前 `complete` 还不能直接拿这个内部 `seg_task_id` 作为来源。

只有原生工具不可用、需要离线排障或开发验证时，才用下面的 CLI 兼容入口。其输出为 JSON：

```text
node "$DSH_PROFILE_DIR/node_modules/@gongch/dsh-tripo3d-creator/bin/tripo-wb.js"
# 或安装后的 npm bin：
npx tripo-wb
```

下文 `tripo-wb` 指该入口。按退出码和 JSON 字段决策，不要靠猜。

## 硬性规则

1. **账户与钱包**
   - 已登录时开始前运行 `account`，向用户展示区域、profile、API 可用余额/冻结余额。若 `account` 报未登录或凭据失效，不要停止：继续 `tripo_wb_quote` 生成 `needsLogin` 的免费本地预估，让用户在卡片登录。不要把网络错误误报为未登录。
   - 明确说明余额是开发者 API 钱包，不是 Tripo Studio 订阅积分。
   - 不自行切换 profile、账户或区域；不打印完整密钥。

2. **先免费估价**
   - 文生：`quote --prompt "..." --model tripo-v3.1 --name ...`。
   - 图生/多视图：只用显式 `--front/--left/--back/--right` 传参考图。
   - `quote` 是本地 dry-run，不扣费；保存返回的 `quoteId`。
   - 操作报价：`quote --operation texture|convert|decimate|uv|rig-check|rig|retarget|segment|complete|smartsegment --source-task <TASK_ID> --params '{"…":"…"}'`。`rig` 必填 `rigType`；`retarget` 来源是 rig 任务并用 `animations` 传 1–5 个 `preset:…`；`complete` 来源是 segment 任务；`smartsegment` 来源需为展开后已下载的 GLB 且只有 model 管线。
   - 向用户展示：输入摘要、模型/贴图或操作参数、费用状态（`costKind: estimated|free|unknown`、`estimatedCredits` 与 `costSource`）、当前余额、过期时间、所有 `advisories` 与 `warnings`。`unknown` 绝不能描述为免费或 0；`costSource:"official-docs"`（如 smartsegment 55 积分、rig-check 免费）必须说明是官方文档依据而非 CLI dry-run。
   - 缺背面警告 `MISSING_BACK_VIEW` 必须原样提醒用户；不要擅自把正面当背面。

3. **必须得到明确批准**
   - 用户没有明确同意这笔确切报价前，禁止 `submit`。
   - 用户只回复“可以/继续”时，确认是针对当前展示的同一个 `quoteId`、金额与输入。
   - 对 `costKind:"unknown"`，用户同意的是“这个来源、这些参数、费用未预估”的确切操作；必须在确认前说清实际费用以任务结算为准。
   - 对 `smartsegment` 的 `costSource:"official-docs"`，用户同意的是“这些参数、官方文档列价 55 积分、没有 dry-run、实际以任务结算为准”的确切操作；不得把它描述成已由 CLI 估价或保证只扣 55。
   - 在 DSH 中，用户发来卡片填充的带 `报价ID` 消息后，用其中的 UUID 调用 `tripo_wb_submit({quoteId})`；最终付费授权必须由用户在原生审批面板点“允许一次”给出。不得绕过 `ctx.approval` 直接提交，也不得把文字确认当作已点击审批。
   - 离线 CLI 才使用 `submit <quoteId> --approve <quoteId>`；批准令牌必须是当前确切报价 ID，不复用旧 ID。

4. **诚实处理提交结果**
   - `accepted`：立即记住/展示真实 `taskId`。后续只用 `status/sync/reconcile`，绝不再提交同一 quote。
   - `rejected`（退出 5 等）：向用户展示 `error.category`、原始 `message`、`request_id`，说明**未创建任务、未扣费**。内容策略拒绝时建议修改输入；不要偷偷换模型/改词重交。原 quote 是终态，需重新估价并重新批准。
   - `uncertain`（退出 7）：明确告诉用户“不确定，不代表失败，也不代表成功”；**绝不重新提交**。运行 `reconcile <quoteId>`：
     - `recovered:true` → 保存新任务 ID 并继续查询；
     - `recovered:false` → 仍不确定，等待后只重复 `reconcile`；
     - 退出 7 / `AMBIGUOUS_RECONCILIATION` → 多个候选，不自动认领，不重交，把候选列表交用户确认。
   - 其他错误按退出码解释；不要把环境错误包装成“再试一次生成”。

5. **进度以服务端任务 ID 为唯一真源**
   - 用 `status <taskId>` 或 `sync` 读取进度。每次只汇报最新 `progress/status`，不要模拟或夸大进度。
   - 在 DSH 中 Host 已有后台自动轮询与自动下载；不要为动画化卡片反复手动 `tripo_wb_status`。离线 CLI 才由调用方按需复查。不要为每次查询创建或建议新任务。
   - 只有 `status:"succeeded"` 才认为完成；`failed/cancelled` 停止并说明，不自动重生成。

6. **下载与验收**
   - 成功后运行 `download <taskId> --out-dir <工作区内新目录>`。报告 `primaryPath`（生成任务通常是 `modelPath`）、`modelPath`（仅有效 GLB）、`previewPath`、文件大小、`actualCredits`。
   - 分割/补洞/智能分割成功后：`segment` 与 `complete` 的 `primaryPath`/`modelPath` 通常是分件 GLB；`smartsegment` 通常是 `seg_model.glb`，并额外下载 `mask.png`（`previewPath` 可能是 mask），分件标签在 `task.diagnostics.parts`。报告标签不要自己从文件名猜。
   - `rig-check` 是例外：它没有产物、`primaryPath/modelPath` 为空，结果在 `task.diagnostics`；成功时只需报告是否可绑定与推荐 `rigType`，不要尝试下载。
   - 如果 `formatMismatches` 非空，说明上游预览扩展名错误、封装已保留原始字节并新增了正确扩展名副本；展示正确路径。
   - 提醒用户旋转查看多视图背面/侧面；如需姿态修正，明确区分原始产物与本地后处理文件，不冒充重新生成。
   - 最终回报：任务 ID、状态、操作、实际交付路径、实际结算积分、余额（若已刷新）。失败/拒绝/取消未出产物时不要声称已交付。

## 标准执行序列

```text
account
quote ...                         # 免费，保存 quoteId
# 或从已完成任务处理：quote --operation convert --source-task TASK_ID --params '{"format":"FBX"}'
# 绑定：quote --operation rig-check --source-task MODEL_TASK_ID
#       → 读取 diagnostics / 推荐 rigType → quote --operation rig --source-task MODEL_TASK_ID --params '{"rigType":"quadruped"}'
# 动画：quote --operation retarget --source-task RIG_TASK_ID --params '{"animations":["preset:idle","preset:walk"]}'
# 分割：quote --operation segment --source-task MODEL_TASK_ID --params '{"granularity":"detailed"}'
# 补洞：quote --operation complete --source-task SEGMENT_TASK_ID --params '{"completionMode":"quick_cap"}'
# 智能分割：quote --operation smartsegment --source-task MODEL_TASK_ID --params '{"granularity":"fine","hint":"..."}'  # 无 dry-run，官方列价
[向用户展示并等待明确批准]
submit <quoteId> --approve <quoteId>
  ├─ accepted → status <taskId> ... → download <taskId>
  ├─ rejected → 展示原因/request_id，停止；改输入需重新 quote+批准
  └─ uncertain → reconcile <quoteId>（只对账，不重交）
```

## 结果解释要点

- dry-run 估价只是本地清单价估算，`smartsegment` 的 55 积分是官方文档列价（无 dry-run）；两者都不代表内容审核通过，实际以成功任务 `credits_consumed` 为准。
- `reconcile` 返回退出码 0 但 `recovered:false` 时，业务状态仍是 `uncertain`。
- `download` 永远不应通过重新生成来“修复”；下载失败只重试同一任务 ID 的下载。
- 账本目录默认 `.tripo-wb`（或 `--state-dir`），不要提交到版本库，不要把真实 API Key 写进提示词或文件。
- 不要自行修改官方 `@vastai/tripo-dsh` 安装包；本模式只是独立工作台。
