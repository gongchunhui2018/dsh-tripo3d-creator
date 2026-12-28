# @gongch/Tripo3D Creator · Tripo CLI Workbench

> 非官方社区插件，与 Tripo 无隶属关系。

> **作者与来源**：由 **Gongch** 原创开发，原始仓库为 [gongchunhui2018/dsh-tripo3d-creator](https://github.com/gongchunhui2018/dsh-tripo3d-creator)。从 **v1.1.0** 起以 **AGPL-3.0-only** 发布（[v1.0.0 曾按 MIT 发布，现已下架，已分发副本仍受 MIT 约束](CHANGELOG.md)）。分发修改版或提供网络服务须保留署名、标注修改并开放对应源代码；请勿去掉作者与来源后改名发布。详见[品牌与署名规则](TRADEMARK.md)。

`@gongch/dsh-tripo3d-creator`（模式显示名 **@gongch/Tripo3D Creator**）是一个**不隐藏任何 Tripo CLI 结果**的薄封装与持久化账本。它把“免费估价 → 用户明确批准 → 只提交一次 → 按任务 ID 查询 → 对账 → 下载 → 校验产物”固化成可测试的状态机。

> 当前版本：**1.1.0**（[变更记录](CHANGELOG.md)）。同一份账本同时驱动 CLI、DSH Agent 工具和客户端卡片；没有另起一套状态。已接入 3D 生成、重新贴图、格式转换、减面、UV、绑定检测、绑定骨骼、预设动画、模型分割、补洞和智能分割。安装后如果客户端卡片没有出现，重启 DSH 即可。

## 安装

环境要求：

- DSH `0.4.0-rc.1` 或兼容版本（桌面版或 CLI 版）
- Node.js ≥ 24
- 已安装 `tripo-cli`（验证版本 0.11.6）。可以执行 `npm install -g tripo-cli@latest`，也可以从 Tripo 开发者平台安装；命令行程序名为 `tripo`
- Tripo 账号。首次使用可以在插件卡片内通过 Tripo 官方设备授权登录；真正提交生成/编辑需要 Tripo API 钱包有余额

> Tripo 的 Studio 订阅和这里使用的 API 钱包是两回事，请确保 API 钱包有可用积分。如果刚安装完 `tripo-cli` 后插件提示找不到它，重启 DSH 让它读取新的 PATH。

### 方式一：DSH 插件页（推荐）

1. 打开 DSH，进入 **插件（Plugins）** 页面。
2. 点击 **添加插件**，在输入框填入：
   - `https://github.com/gongchunhui2018/dsh-tripo3d-creator`
   - 或 `github:gongchunhui2018/dsh-tripo3d-creator`
3. 点击 **安装**。完成后如果出现 **立即启用**，点击它；否则在插件列表中确认 **@gongch/Tripo3D Creator** 已启用。
4. 如果输入框上方的卡片或右侧 3D 查看器没有出现，重启 DSH。
5. 新建会话，在模式/预设中选择 **@gongch/Tripo3D Creator**。

### 方式二：命令行

需要 `dsh` 命令在 PATH 中。`<profile>` 填当前使用的 profile（Web 版通常为 `web`，Desktop 版通常为 `desktop`）：

```bash
dsh plugin --profile <profile> add "github:gongchunhui2018/dsh-tripo3d-creator"
```

该命令默认安装 `main` 分支的当前版本（AGPL-3.0-only）。历史 v1.0.0 的 MIT 发布包和公开历史已下架（已获得的副本仍可按 MIT 使用）；不要将 v1.1.0 及以后版本当作 MIT 使用。安装或更新后如果卡片或查看器没有出现，重启 DSH。

### 方式三：发布包

从 [Releases](https://github.com/gongchunhui2018/dsh-tripo3d-creator/releases) 下载 `.tgz` 发布包后，在 **插件 → 添加插件** 中选择 tarball，或执行：

```bash
dsh plugin --profile <profile> add /path/to/gongch-dsh-tripo3d-creator-1.1.0.tgz
```

npm 包名预留为 `@gongch/dsh-tripo3d-creator`；当前仅通过 GitHub 和 GitHub Releases 分发，npm 发布状态见 [Releases](https://github.com/gongchunhui2018/dsh-tripo3d-creator/releases)。

## 第一次体验

可以先免费体验估价和查看器，不必立刻消耗积分：

1. 新建 **@gongch/Tripo3D Creator** 会话，输入一条生成需求，例如“用 Tripo 生成一只青花瓷风格的中华田园犬”。Agent 会先调用 `tripo_wb_quote`，在输入框上方弹出报价卡。
2. 在卡片中切换模型（v3.1 / v3.5 / P2）、贴图与 PBR，价格会免费重新估价。**点击“确认”只会把报价信息填入输入框，不会自动发送，也不会扣费**；关闭卡片即可放弃。
3. 已登录且 API 钱包有余额时，发送填好报价的信息后会弹出 DSH 原生审批；点击“允许一次”才会真正提交并消耗 Tripo 积分。未登录时可先在卡片内登录；未登录的预估报价不能提交。
4. 生成成功后右侧会自动打开 3D 查看器，可旋转、缩放、重置和下载 GLB。之后可以继续让 Agent 做重新贴图、格式转换、减面、UV、绑定检测、绑定、预设动画、分割、补洞或智能分割；编辑报价出现时会先在右侧展示来源模型。

演示视频可在 [Releases](https://github.com/gongchunhui2018/dsh-tripo3d-creator/releases) 中查看或下载。

## 为什么自己包一层

本次对官方 `@vastai/tripo-dsh@0.2.3` 的测试表明，问题主要不是生成能力，而是适配层丢失了可观察性：

| 已发现的问题 | 本封装的处理 |
| --- | --- |
| 原生 `tripo_submit` 对审核拒绝和成功任务都返回 `unknown` | 以 CLI 原始退出码 + 结构化 stdout 分类；成功必须保存真实 `task_id`，明确拒绝为 `rejected`，只有网络/超时等真不确定情形为 `uncertain` |
| 内容策略拒绝没有可见原因 | 保存并透出 `exit_code / api_code / http_status / error / suggestion / request_id`，不提示重交同一 quote |
| 查询一次多一张卡片 | 阶段 1 用 `task_id` 唯一账本；阶段 2 UI 只投影账本，不再为每次查询新建卡 |
| 进度不同步 | 每个任务只存一份 `status/progress/updatedAt`，由 `sync/status` 从服务端更新，不保存多份互相矛盾的快照 |
| 生成前费用未知 | 生成报价返回数值型 `estimatedCredits`；处理操作若 CLI 未返回数值，明确标记 `costKind:"unknown"`，不当作免费或 0。`submit` 要求精确批准且余额不足即本地阻断 |
| `preview.png` 实际是 WebP | 下载后检查 magic bytes；保留原文件，同时按真实编码生成字节相同的正确扩展别名并记录 `formatMismatches` |
| 多视图漏背面无警告、姿态不明确 | 缺 `--back` 时给出 `MISSING_BACK_VIEW` 与覆盖不全提示；参考图按角色文件名逐字节复制，不重编码 |

## 阶段 2：输入框上方的会话级悬浮卡

### 对话里发生什么

1. Agent 调用 `tripo_wb_quote`（免费 dry-run）。Host 把报价与当前 `sessionId` 绑定；`client.js` 在 `conversation.input.dock` 注册一张 **会话级悬浮卡**（与任务面板同一层，位于输入框上方），新报价**默认展开**，通过 `GET /plugin-tripo-wb/dock?sessionId=...` 更新：
   - Prompt、模型分段选择（v3.1 / v3.5 / P2）、贴图开关、PBR 开关、只读区域和预计消耗积分；模型切换后下一行显示该模型的官方定位小字（H3.1 高精度、H3.5 旗舰高细节、P2 原生四边面）；生成中只显示 `生成中 55%` 文字，不再画进度条。头部左侧图标使用 `assets/tripo-logo-mark.svg`（取自 Tripo 开发者平台官方 logo 的图标部分）。
   - 模型、贴图、PBR 改动会调用 `POST /action {action:'reprice'}` 免费重新估价，换成新 `quoteId`；旧报价 `expired` + `supersededBy`，不能再用旧 ID 提交。`pbr=true` 强制 `texture=true`，关闭贴图也会关闭 PBR。
   - 处理/动画/网格操作（`texture / convert / decimate / uv / rig-check / rig / retarget / segment / complete / smartsegment`）的卡片不显示模型/贴图/PBR 编辑控件，而是显示操作名、来源任务和只读参数；来源、参数都由 Host 从账本与 dry-run 计划生成（`smartsegment` 例外，见阶段 3）。`rig-check` 成功后卡片会显示 `riggable` 与推荐 `rig_type`，不会尝试下载文件；`smartsegment` 成功卡显示分件数量，悬停徽标可看分件名称。
   - 右下角“确认”由 `inputActions.setDraft()` 把生成的 `<prompt>\n【模型：…｜贴图：…｜PBR：…｜报价ID：uuid】` 或操作的 `请对来源任务 … 执行「…」\n【操作：…｜参数…｜来源任务：…｜报价ID：uuid】` 填入输入框并收起卡片，**不自动发送、不扣费**；已有非空草稿时需再点一次确认替换。
   - 它不挂在 `tool.call.toolview` 过程区，所以**回合完成后不会随过程折叠而消失**；切换到其他会话不会串卡，`dock-dismiss` 后也不会翻出更早的报价。
2. 用户发送填充后的消息，Agent 直接以消息中的 `报价ID` 调用 `tripo_wb_submit`（不再调用额外工具或重新估价）。工具先校验报价未过期、账户一致且余额足够，再通过 DSH `ctx.approval.request()` 在输入框上方弹出原生审批面板：生成报价写明模型、贴图、PBR、作品名、预计积分与 API 余额；处理操作写明操作与来源任务，若 `costKind:"unknown"` 则明确写“Tripo CLI 未返回该操作的估价，实际费用以任务结算为准”，不显示 `null`、不按 0 或免费处理。只有用户在面板点“允许一次”，才调用 `WorkbenchService.submit`；`rejected` / `cancelled` / `unavailable` 一律不提交、不扣费。旧 HTTP `approve` 动作已禁用并返回 403。
3. Host 后台 worker 每 `pollMs`（默认 1500ms）执行唯一状态同步：`queued/running → success`；`uncertain` 用带退避的 `reconcile` 查 usage；任务成功自动 `download` 并校验产物 / 修正预览别名。Agent 不再需要反复调用状态工具来驱动进度。
4. **同一张悬浮卡原位更新**：提交中、处理/生成进度、拒绝、过期都在同一卡内显示。下载完成后卡片不再展示结果正文，自动收起为单行：品牌、作品名、完成与实扣积分、DSH 风格分体“打开方式”控件和关闭按钮；不显示缩略图、任务 ID、模型路径、下载/复制按钮。拒绝带原始原因/`request_id`；不确定只提供“立即核对账户任务”，没有重交按钮。
5. **自动打开右侧查看器**：常驻的悬浮卡组件自己就是任务 watcher。`succeeded` 且存在已校验的 GLB 时向 Host `claim-open` 原子认领一次打开权，成功后调用 `ctx.sidebarRight.openTab('gongch-3d-viewer', { params: { taskId } })`，打开插件自己的右侧 `3D 查看器` 标签。刷新、重复轮询不会再弹。若自动打开失败，才展开显示错误与“重试 3D 查看器”。只有非 GLB 产物（如 FBX/OBJ）时不会认领查看器，只保留系统“打开方式”控件。
6. **DSH 风格打开控件**：成功卡片右侧的紧凑分体按钮用 `remote.desktopFiles.canOpen/applications/open`：主按钮按系统默认应用打开 GLB，下拉列出应用并带“显示文件位置”；无桌面能力时隐藏。它沿用 DSH `Menu`、`IconChevronDownOutlineRegular` 和同一套尺寸样式，但 DSH 的 `OpenTargetButton` 未对外导出，因此由本插件实现等价控件，不引用其私有路径。

### 阶段 1：通用 Operation 与四种处理操作

报价不再只认识“生成一次模型”。阶段 1 已支持从账本中一个 **已成功并已下载** 的任务取输入，对同一份模型继续处理：

| `operation` | 中文 | 主要 `params` | CLI 计划 / 提交 |
| --- | --- | --- | --- |
| `texture` | 重新贴图 | `textureQuality`（fast/standard/detailed/extreme）、`pbr`、`textureAlignment`、`texturePrompt`、`textureModel` | `tripo model texture … --dry-run` / `model texture … --no-wait` |
| `convert` | 转换格式 | 必填 `format`（GLTF/USDZ/FBX/OBJ/STL/3MF），以及 `faceLimit`、`textureSize`、`textureFormat`、`quad`、`flattenBottom`、`fbxPreset`、`exportOrientation`、`scaleFactor`、`pivotToCenterBottom`、`exportVertexColors` | `make <source> --then convert:… --dry-run` / `model convert …` |
| `decimate` | 减面 | `faceLimit`、`model`（v3.0/v2.0/v1.0）、`quad`、`bake`、`smartUv` | `make <source> --then decimate:… --dry-run` / `mesh decimate …` |
| `uv` | 重新展开 UV | `bake`、`exportOrientation` | `make <source> --then uv,… --dry-run` / `mesh uv …` |

- 工具调用：`tripo_wb_quote({ operation: "convert", sourceTaskId: "<已完成任务 UUID>", params: { format: "FBX" } })`。Host 从账本找到该任务已下载的模型文件；缺失、未成功或不支持的扩展名会在本地拒绝。 
- `operationParams` 只接受已知键，类型或枚举不对直接 `INVALID_INPUT`，不会静默忽略拼写错误。
- **费用三态**：`estimated`（有数值）、`free`（CLI 明确返回 0）、`unknown`（CLI 返回 `null`）。当前这四种后处理在真实 `tripo-cli 0.11.6` 的 dry-run 中均可能返回 `null`；`unknown` 不会写成 0，也不会显示成免费。审批和卡片都会明确显示“费用未预估”，余额为正时仍必须经 DSH 原生“允许一次”才能提交；余额为 0 时本地阻断 `INSUFFICIENT_BALANCE`。任务成功后以实际 `credits_consumed` 结算。
- **产物选择**：`task.artifacts.primaryPath` 是本次交付文件；`modelPath` 仅在存在通过 magic bytes 校验的 GLB 时写入。生成任务仍强制要求有效 GLB；转换到 FBX/OBJ 等格式不会因为缺少 GLB 而报错，也不会把 FBX 塞进 GLB 查看器。
- 登录后自动重估价会保留操作、来源与参数；生成专用的模型/贴图/PBR 重新估价不会改写处理操作。账号、区域、过期、余额、一次性提交、拒绝、不确定对账与成功下载仍沿用同一套状态机。

### 阶段 2：绑定与动画

在阶段 1 的同一套 Operation 上新增：

| `operation` | 中文 | 输入 | 主要 `params` | 费用 |
| --- | --- | --- | --- | --- |
| `rig-check` | 绑定检测 | 已成功任务中已下载的模型 | 无 | 官方 CLI 文档明确免费；`costKind:"free"`、`estimatedCredits:0`，仍保留一次性原生审批 |
| `rig` | 绑定骨骼 | 已成功任务中已下载的模型 | 必填 `rigType`（biped/quadruped/hexapod/octopod/avian/serpentine/aquatic/others）；可选 `model`（v3.0/v2.5/v1.0）、`spec`（仅 biped：tripo/mixamo/actorcore/unity/unreal/vrm）、`outFormat`（glb/fbx） | `unknown`（CLI dry-run 不返回数值） |
| `retarget` | 应用预设动画 | **必须是已成功的 rig 任务 ID** | `animations`（1–5 个 `preset:…`，也接受单个 `animation`）、`outFormat`（glb/fbx）、`animateInPlace` | `unknown`，官方说明按动画数量计费 |

- `rig-check` 直接命令 `tripo anim check` **没有 `--dry-run`**。因此报价阶段用 `make <source> --then rig-check --dry-run` 做本地计划，提交时才调用一次 `anim check <source> --no-wait`。完成后 `task.diagnostics` 保存 `{ riggable, rigType }`，界面显示“可绑定 · 推荐 quadruped”等结果；该任务没有模型产物，Host 明确跳过下载，也不会卡在“正在保存”。
- `rig` 的 `rigType` 是必填项，避免把四足或奇幻生物误按默认 biped 付费。未显式给 `model` 时 Host 按体型解析：quadruped/hexapod/octopod/avian/serpentine/aquatic → `v2.5-20260210`；biped/others → `v3.0-20260909`。`others` 只允许 v3.0；v1.0 只支持 biped；`spec` 只支持 biped，其中 actorcore/unity/unreal/vrm 需要 v3.0。所有解析结果都会写入报价与原生审批，提交时传显式 `--model`。
- `retarget` 不接受本地文件，而是把成功 rig 任务的 UUID 作为 CLI 输入；Host 会先验证来源任务类型为 `animate_rig`，否则本地拒绝。CLI 的 `--then` 一次只能写一个 retarget 动画，所以 1–5 个动画会分别跑免费 dry-run 校验，再合并为同一张报价；最终仍只提交一次 `anim retarget <rigTaskId> --animation …`。动画名必须是 `preset:…`，重复名称会被拒绝，避免重复计费。原生审批会列出所有动画、数量、导出格式与原地动画开关。
- 绑定/动画的 `outFormat` 为 `fbx` 时，`primaryPath` 是 FBX；若同时存在有效 GLB 才设置 `modelPath`。`rig-check` 没有产物，因此 `primaryPath`/`modelPath` 都是 `null`。

### 阶段 3：分割、补洞与智能分割

| `operation` | 中文 | 输入 | 主要 `params` | 费用 / 产物 |
| --- | --- | --- | --- | --- |
| `segment` | 分割模型 | 已成功任务中已下载的模型 | `granularity`（simple/balanced/detailed，默认 balanced）、`splitByConnectivity`（默认开启） | `unknown`；输出带语义分件的 GLB 与预览 |
| `complete` | 补洞 | **必须是已成功的 `mesh_segmentation` 任务** | `completionMode`（ai_completion/quick_cap，默认 ai_completion） | `unknown`；输出补全后的 GLB 与预览 |
| `smartsegment` | 智能分割 | 已成功任务中已下载的 **GLB**；仅 model 管线 | `granularity`（coarse/medium/fine，默认 medium）、可选 `hint`（≤1024 字符） | 官方文档列价 **55 积分**；`costSource:"official-docs"`；输出分件 GLB、PNG mask、分件标签和内部任务 ID |

- `segment` 通过 `make <source> --then segment:model=v2.0-20260430,segmentation_granularity=…,split_by_connectivity=… --dry-run` 做本地计划；提交执行一次 `mesh segment`。当前只暴露粒度与连通分量开关；`ref_image`、`segmentation_mode=color`、`prompt` 尚未开放。
- `complete` 只接受 `mesh_segmentation` 任务，不接受文件或普通生成任务；Host 在报价阶段按来源任务类型本地拒绝。计划走 `make <segmentTaskId> --then complete:completion_mode=… --dry-run`，提交执行一次 `mesh complete <segmentTaskId>`。当前暂未开放 `part_names` 子集补洞。
- `smartsegment` 只接受 GLB；当前只开放 model 管线（`seg_type=model`），image 管线需要后续 2D 输入能力。Host 本地检查来源 GLB 和参数，**不会伪造 dry-run，也不会在报价阶段调用该付费命令**。由于 CLI 没有 dry-run，费用来自 Tripo 官方文档列价：`costKind:"estimated"`、`estimatedCredits:55`、`costSource:"official-docs"`；卡片、工具文本与原生审批都会明确说明“官方文档列价、没有 dry-run、实际以任务结算为准”。若余额低于 55，本地仍会阻断。
- 智能分割完成后，`task.diagnostics` 保存 `parts`（来自输出 `prompt` 的分件名）、`innerSegTaskId`、`innerModelTaskId`；`tripo_wb_status` 文本和卡片徽标会显示分件信息。下载后 `primaryPath` 为分件 GLB，`previewPath` 通常是 PNG mask；两者都在任务的文件列表中。当前 `complete` 仍只接受账本中独立成功的 `segment` 任务，尚未把智能分割返回的内部 `seg_task_id` 直接作为补洞来源。
- 这三类任务的产物都是单个模型 GLB（智能分割另带 mask/标签），因此不需要新的多文件查看器；现有 `primaryPath`、下载校验和 GLB 右侧查看器继续复用。

### 来源模型预览（编辑前）

- 任何操作报价只要来源任务有已校验的 GLB，`publicQuote` 就会返回 `sourcePreviewTaskId`。客户端在报价首次出现时调用一次性同源动作 `POST /action {action:'claim-source-preview'}`，随即在右侧 3D 查看器打开来源模型，页面标题显示 `编辑前模型 · …`，底部徽标显示 `编辑前预览 · 来源任务 …`。
- 这个 claim 只写报价上的 `sourcePreviewOpenedAt`，**不会提交报价、不会新增审批、不会扣费、不会下载或创建任务**。同一张报价只自动打开一次；重新估价/登录后重估得到的新 `quoteId` 各自拥有一次预览机会。
- 这次预览只针对已有的来源任务，不会重放旧任务的“成功→自动打开”流程；当操作本身提交并成功后，现有 `claim-open` 仍会用新任务结果切换右侧查看器（GLB 才进入，非 GLB 只保留系统打开方式）。
- 如果来源任务只有 FBX/OBJ 等非 GLB 产物，或缺少已下载 GLB，则 `sourcePreviewTaskId` 为空，右侧不会自动打开；操作卡片会显示“来源任务没有可预览的 GLB”。自动打开失败时卡片提供“重新打开编辑前模型”重试。

### 未登录时

- `tripo_wb_quote` 在 `tripo whoami` 返回未登录/凭据失效时仍会运行本地 `tripo make --dry-run`（已验证它不需要 API Key），生成带 `needsLogin: true` 的免费预估；网络故障和读取余额失败仍按原错误抛出，不会误报为未登录。
- 悬浮卡显示 `未登录 · 预估 N 积分`（未预估费用时显示 `未登录 · 费用未预估`）；区域显示“登录后确认”，右下角不出现“确认”，而显示账号站点（中国大陆 `cn` / 海外 `ov`）和“登录 Tripo”。生成的模型、贴图、PBR 仍可免费切换；处理操作不提供这些编辑项，但可先看来源、参数和费用状态。
- 登录走 Tripo CLI 官方设备授权：`POST /action {action:'login-start'}` 执行 `tripo login --region cn|ov --no-wait --no-open --json`，返回验证链接与一次性 code；用户授权后 `login-complete` 再检查同一个 pending grant。插件只转发链接和 code，不读取、不保存、不要求粘贴 API Key。
- 登录成功后生成报价按原 prompt/模型/贴图/PBR 重新估价，处理操作则保留原来源与参数重新估价；旧未登录预估作废，新账户绑定报价恢复正常的“确认”流程，仍需用户点确认并经过 DSH 原生审批。未登录预估会被 `validateSubmit` 以 `LOGIN_REQUIRED` 拒绝，不能提交或扣费。

### 右侧 3D 查看器

- **不是 Browser 标签**：DSH Browser 只接受 HTTP(S)，并拒绝 `dsh-app:` 应用 origin，无法加载插件同源页面。本插件通过 `ctx.sidebarRightTabs` 注册自己的 `gongch-3d-viewer` 标签，在该标签内的同源 iframe 加载 `plugin-tripo-wb/viewer?taskId=…`，因此沿用应用 origin 的认证，且不会出现“只支持 HTTP 和 HTTPS 地址”的错误；无需外网 CDN。
- Three.js 0.188.0 已 vendored 到 `vendor/three/`（MIT，见 `vendor/three/LICENSE`）：`GLTFLoader`、`OrbitControls`、`RoomEnvironment` 等离线可用。
- 页面从 Host 的 `/plugin-tripo-wb/model?taskId=` 读取账本记录的已校验 GLB（不是输入视频/参考图）；带同源认证、严格只读账本路径；预览图路由 `/preview` 按真实 MIME 返回。
- 支持拖拽旋转、滚轮缩放、右键平移、自动旋转开关、重置视角、下载 GLB；若有嵌入动画片段自动播放第一段；显示任务类型、进度/实扣、更新时间、模型包围盒 tooltip。
- 默认斜前方视角同时照顾标准 `+Z` 正面与 Tripo 有时旋转到 `+X` 的原始姿态；仍可自由旋转验收背面。它不篡改原始 GLB。

### 新增 Host/Client 文件

| 文件 | 作用 |
| --- | --- |
| `src/ui-service.js` | 共享 Host 服务：串行队列防止双击/并发双提；后台轮询活跃任务；不确定提交退避对账；成功后自动下载；`claimOpen` 一次性认领；`dock(sessionId)` 取该会话最新未关闭报价；`dismissDock` 持久关闭；`startLogin`/`completeLogin` 驱动官方设备登录 |
| `runtime.js` | DSH Host 入口：注册 6 个 `tripo_wb_*` 工具、模式 skill、同源认证 HTTP bridge、静态查看器资产；报价调用时把 `sessionId` 写进账本；`/dock` 只返回当前会话的最新状态 |
| `client.js` | 浏览器半：`window.__ModuleLoader__.load` 注册 `conversation.input.dock` 会话级悬浮卡，`TripoDock` 轮询 `/dock` 并以同一组件渲染待确认/提交/运行/成功/拒绝/过期状态；自动打开右侧查看器；成功时用 `desktopFiles` 渲染 DSH 风格打开控件 |
| `assets/viewer.html`、`assets/viewer.js` | 离线 GLB 查看器 UI |
| `vendor/three/` | Three.js 0.188.0 MIT 运行时和所需 loader/controls，离线自带 |
| `cordis.patch.yml`、`locale/`、`icon.svg` | DSH bundle 配置与产品文案 |

六个原生工具：`tripo_wb_account`、`tripo_wb_quote`、`tripo_wb_submit`、`tripo_wb_status`、`tripo_wb_reconcile`、`tripo_wb_download`。工具行使用 DSH 默认展示，不再注册自定义 `tool.call.toolview`；所有可见报价与任务状态来自会话级悬浮卡。后端仍保留原有 `tripo-wb` CLI 用于终端/离线排障。

### Agent 模式：@gongch/Tripo3D Creator

`cordis.patch.yml` 除了注册 Workbench Host，还插入本插件自己的 Agent Preset：

- **包名**：`@gongch/dsh-tripo3d-creator`
- **显示名**：`@gongch/Tripo3D Creator`
- **Preset id**：`gongch-tripo3d-creator`，由本插件独立声明，与任何官方 preset 无关。
- **Persona**：原创 3D 设计师；先 `tripo_wb_quote` 出悬浮卡，等用户文字明确确认后才可 `tripo_wb_submit`；付费授权只认 DSH 原生审批面板的“允许一次”；拒绝不重试；不确定只对账；多视图缺背面必须提醒。
- **专属工具**：本插件注册的 `tripo_wb_*` 六个工具与 `tripo-cli-workbench` skill（Tripo Workbench 引擎）。
- **专属 AI2UI**：`conversation.input.dock` 的交互式悬浮卡按会话常驻，跨回合原位提供配置、重新估价、确认填输入框、进度、成功和错误，并持有任务 watcher 自动打开右侧查看器；付费授权只走 DSH 原生审批面板，不从卡片提交。
- **复用 DSH 原生控件**：客户端直接 `require('@deepseek-ai/dsh-client-ui-primitives/client')` 使用内置 `SegmentedControl`（模型）、`Switch`（贴图/PBR）、`Button`（确认、核对、查看/复制等）、`IconChevronUpOutlineRegular` / `IconChevronDownOutlineRegular`（收起/展开）；它们都在 DSH 共享基线表中，无需额外依赖或 `dsh.client.external`。确认按钮采用 `Button` primary 并把背景覆为 `--dsw-alias-label-primary`（浅色主题下为黑色）。
- **官方积分视觉**：`预计消耗` 使用 Tripo 官方品牌黄 `#f9cf00` 的积分图标、黑色大号积分数字和透明底；积分图标 SVG 直接使用官方样式里的 `--un-icon` 路径（`viewBox="0 0 24 24"`），没有自行重画积分图标。

该模式完全由本插件的 `@gongch/dsh-tripo3d-creator` 定义和驱动：persona、6 个 `tripo_wb_*` 工具、AI2UI 卡片、右侧查看器都在此插件内，运行时只调用外部 `tripo` CLI；不 import、不启用、不依赖官方 `@vastai/tripo-dsh`。

**渲染进程诊断**：`client.js` 在模块求值、factory 开始、apply 成功/异常时向 `plugin-tripo-wb/action` 发不含提示词/密钥的 `client-diag` 信标，Host 追加到 `<stateDir>/client-diag.jsonl`。Host 启动后还会把 DSH 的 client-modules boot graph 摘要写入 `<stateDir>/boot-diag.json`。DSH 只把“Loader 行名是精确包名”的包识别为客户端插件，所以本 bundle 的 Host 行必须写 `@gongch/dsh-tripo3d-creator`，不能写 `/runtime` 子路径；`test/bundle.test.mjs` 会锁住这一约束。

## 前置条件

- Node.js ≥ 24（仅用内置模块，无第三方依赖）
- 已安装 `tripo-cli` 0.11.6（本次验证版本）。已登录会直接进入正常估价/提交流程；未登录也可先免费估价，并在悬浮卡内通过官方设备授权登录。
- 默认只使用当前活动 profile，不切换账户、区域或凭据。`account` 会明确显示 API 余额；**Studio 订阅不是这个钱包**。

直接运行：

```bash
node ./bin/tripo-wb.js --help
# 或安装后使用 npm bin
npx tripo-wb --help
```

所有结果输出到 stdout 的 JSON；业务错误也是结构化 JSON，并带明确非零退出码。不会使用 `--quiet` 提交，不丢弃 stderr。

## 推荐流程

```bash
# 1. 只读核对账户与 API 钱包；不切换 profile
tripo-wb account --state-dir .tripo-wb

# 2. 免费估价（本地 dry-run，真的不提交、不扣费）
tripo-wb quote --state-dir .tripo-wb \
  --prompt "一只原创的陶瓷猫摆件，坐姿，圆润造型，干净背景" \
  --model tripo-v3.1 --name ceramic-cat

# 3. 只有用户明确同意这次确切报价后，才带上同一个 quoteId 作为批准令牌
tripo-wb submit <quoteId> --approve <quoteId> --state-dir .tripo-wb

# 4a. 正常 accepted：按 task id 查询（不会新建或重复提交）
tripo-wb status <taskId> --state-dir .tripo-wb
# 4b. 只有返回 uncertain 时才运行；根据 usage 找新任务，仍找不到就继续等，不重交
tripo-wb reconcile <quoteId> --state-dir .tripo-wb

# 5. 服务端状态 success 后下载并校验
tripo-wb download <taskId> --state-dir .tripo-wb --out-dir ./tripo-artifacts/my-model
```

### 图生 3D / 多视图

```bash
# 单张图
tripo-wb quote --front photo.jpg --model tripo-v3.1

# 多视图：用显式角色，不靠猜文件名；建议前、后、左、右都给
tripo-wb quote \
  --front refs/front.jpg --left refs/left.jpg --back refs/back.jpg --right refs/right.jpg \
  --model tripo-v3.1 --name my-robot
```

`quote` 会把参考图**逐字节**复制到 `<stateDir>/inputs/<quoteId>/<role>.<ext>`，记录原路径、大小、SHA-256。角色来自命令行参数，不依赖用户原文件名。只提供前/左/右而没提供 `--back` 时，估价仍可用，但 `advisories` 会明确警告：未见背面可能被错误推断。单张 `--front` 是单图模式，不触发多视图缺背面警告。

## 命令参考

| 命令 | 是否可能花钱 | 作用 |
| --- | --- | --- |
| `account [--profile NAME]` | 否 | `whoami` + `balance`，输出区域、profile、脱敏密钥尾标、API 可用/冻结余额 |
| `quote ...` | 否 | 生成报价调用 `tripo make ... --dry-run --json`；`--operation texture\|convert\|decimate\|uv\|rig-check\|rig\|retarget\|segment\|complete\|smartsegment --source-task TASK_ID [--params JSON]` 则运行对应操作计划。`retarget` 来源必须是 rig 任务，`complete` 来源必须是 `mesh_segmentation` 任务。`smartsegment` 没有 dry-run，不调用付费命令，按官方文档列价报价。保存报价与参考图/操作参数；其余未知费用不伪造数值 |
| `submit <quoteId> --approve <quoteId>` | **是** | 先核对过期、账户指纹、余额（`unknown` 仅要求余额 > 0，不按 0 计算），再保存 `submitting` 和 usage 基线，最后按报价类型执行一次 `make` / `model texture` / `model convert` / `mesh decimate` / `mesh uv` 的 `--no-wait --yes --json --no-open` |
| `reconcile <quoteId>` | 否 | 仅对 `uncertain/submitting`：用 usage 基线找新增且类型匹配的任务；恰好一个才恢复为 `accepted`，零个保持不确定，多个报歧义 |
| `sync [taskId]` / `status <taskId>` | 否 | 用 `tripo task get <id> --json` 更新账本，成功时写入实际 `credits_consumed` |
| `download <taskId> [--out-dir DIR]` | 否 | 只允许下载成功任务；生成强制校验 GLB magic/MIME，处理操作返回 `primaryPath`（如 FBX/OBJ），仅在有效 GLB 存在时设置 `modelPath`；继续处理预览命名问题 |
| `tasks` / `show <id>` | 否 | 查看本工作台账本中的任务或某报价/任务详情 |

### 状态机

```mermaid
stateDiagram-v2
    [*] --> estimated: quote (free, dry-run)
    estimated --> expired: expiresAt passed
    estimated --> submitting: submit with exact approval + balance/account OK
    submitting --> accepted: exit 0 + task_id
    submitting --> rejected: explicit policy/auth/balance/input rejection (terminal)
    submitting --> uncertain: timeout/network/exit 0 without task_id/unclassified
    uncertain --> accepted: reconcile finds exactly one new matching task
    uncertain --> uncertain: reconcile finds none yet (do not resubmit)
    accepted --> queued/running/succeeded/failed/cancelled: sync from provider
    succeeded --> [*]: download + verify
```

任务状态 `queued/running/succeeded/failed/cancelled/unknown` 由服务端原始状态映射，`succeeded` 才允许下载。失败的 quote 是终态，不能在同一 `quoteId` 上再次提交；需要重新估价并再次获批。`uncertain` 也绝不允许重交同一报价。

处理操作的 CLI 示例（只读 dry-run）：

```bash
tripo-wb quote --operation convert --source-task <TASK_ID> \
  --params '{"format":"FBX","fbxPreset":"blender"}' --name "robot fbx"
tripo-wb quote --operation texture --source-task <TASK_ID> \
  --params '{"textureQuality":"detailed","pbr":true}'
tripo-wb quote --operation rig-check --source-task <MODEL_TASK_ID>
tripo-wb quote --operation rig --source-task <MODEL_TASK_ID> \
  --params '{"rigType":"quadruped","outFormat":"fbx"}'
tripo-wb quote --operation retarget --source-task <RIG_TASK_ID> \
  --params '{"animations":["preset:idle","preset:walk"],"animateInPlace":true}'
tripo-wb quote --operation segment --source-task <MODEL_TASK_ID> \
  --params '{"granularity":"detailed","splitByConnectivity":false}'
tripo-wb quote --operation complete --source-task <SEGMENT_TASK_ID> \
  --params '{"completionMode":"quick_cap"}'
tripo-wb quote --operation smartsegment --source-task <MODEL_TASK_ID> \
  --params '{"granularity":"fine","hint":"separate head, body and legs"}'
```

### 退出码

| 退出码 | 含义 |
| --- | --- |
| 0 | 命令成功；注意 `reconcile` 的 `recovered:false` 仍是成功执行的查询，业务状态看 JSON `status:"uncertain"` |
| 1 | 环境/账本错误，或确定的服务端拒绝但无专门分类 |
| 2 | 用法错误、未给精确批准、报价过期、输入未通过本地 CLI 校验 |
| 3 | 认证错误或提交时账户/profile/区域/密钥与报价时不一致 |
| 4 | API 钱包余额不足（本地阻断，未调用生成） |
| 5 | Tripo 明确的内容策略拒绝，如 API code 2008；`charged:false`，终态 |
| 6 | 任务尚未成功，暂不能下载 |
| 7 | 提交结果不确定 / 对账查询网络失败 / 下载失败；不要重新生成 |
| 8 | 找不到 quote、task 或远端资源 |

## 文件与安全

- 默认账本目录 `./.tripo-wb`（可用 `--state-dir` 或 `TRIPO_WB_STATE_DIR` 覆盖），账本 `ledger.json` 原子写入、权限 `0600`；参考图副本在 `inputs/<quoteId>/`。
- 账本含提示词、报价/任务 ID、状态、费用、产物路径；**不保存 API Key、完整认证头或短信/设备授权码**。`account.keyMasked` 来自 CLI 自己的脱敏输出。
- 产出默认写 `./tripo-artifacts/<quoteId>/`（`quote --out-dir` 或 `download --out-dir` 可覆盖）。原始产物不改写；格式错误时只新增正确扩展的副本。
- 当前账本是单机单写者模型，未实现跨进程锁/多人并发。足够阶段 1 的顺序 Agent 流程；做 UI 时若允许多个并发调用，应加锁或换 SQLite。

## 验证情况

```bash
npm test
# 等价于：node --test test/*.test.mjs
```

- **38 个自动化测试全部通过**（CLI/状态机 23 + UI 服务 9 + Host/HTTP 集成 1 + bundle/client/许可证源契约 5），使用 `test/fixtures/mock-tripo.js` 模拟 CLI，零网络、零真实积分。覆盖：估价 dry-run、未登录免费预估、`LOGIN_REQUIRED` 本地阻断、设备登录 start/complete、登录后自动账户绑定重估、PBR 强制贴图、模型/贴图/PBR 重新估价并作废旧报价、原生审批拒绝/不可用/允许一次、旧 HTTP 批准入口禁用、审批后一次性提交、会话级 dock 快照与持久关闭、内容策略拒绝透传、网络不确定后 usage 对账恢复、无候选保持不确定、exit 0 无 task_id、余额不足本地阻断、过期、账户变更、进度同步、结算、下载格式修正；以及四种操作的 dry-run 报价、未知费用 `costKind:"unknown"` 的原生审批文案与不显示 `null/NaN`、未知费用余额为 0 的本地阻断、操作报价重新估价不丢失来源/参数、操作提交走正确直连命令、操作不确定提交按任务类型对账且不重交、非 GLB `primaryPath` 下载且不误认领 3D 查看器；`rig-check` 免费诊断、无 dry-run 直连命令的报价/提交差异、`riggable/rig_type` 诊断结果存储、跳过诊断下载且不长期占用后台 active 状态；`rig` 必填体型、模型解析、显式 v2.5/v3.0、FBX 产物、直连 `anim rig`；`retarget` 必须来自 rig 任务、1–5 个动画校验、逐动画 dry-run、一次直连提交、原生审批参数摘要；`segment` 干跑与直连分割、`complete` 仅接受 `mesh_segmentation` 来源、分割后补洞与下载；`smartsegment` 无 dry-run 且报价阶段绝不调用真实命令、55 积分的 `official-docs` 费用源、本地 GLB/参数校验、直连 `mesh smartsegment`、GLB+mask 下载、`parts`/内部任务 ID 诊断、卡片分件数量；来源模型预览一次性 claim、无提交无审批无任务、重估后新报价重新获得预览、无 GLB 来源不请求预览、查看器编辑前标签、claim-source-preview HTTP 动作；skill provider 完整定义、客户端发现、dock 注册、确认填输入框字段及自定义查看器标签/相对资源路径约束；AGPL 许可证、原仓库来源声明、所有原创源码的版权与 SPDX 头。
- **真实端到端已再次验证**：2026-12-24 的真实会话里，`tripo_wb_submit` 弹出 DSH 原生审批并由用户点击“允许一次”，原创《青花瓷·中华田园犬》任务成功、实扣 20 积分；悬浮卡在输入框上方显示并保持，自动打开逻辑认领了查看器。查看器第一个版本误用了 Browser 标签而被协议校验拒绝；改为自定义 `gongch-3d-viewer` 标签并修正 iframe 的 import map 与相对状态/模型路由后，已在同一会话真实加载并显示该模型。另有 mock answerer 覆盖审批 allowed-once / rejected / cancelled / unavailable / 无审批通道分支。
- **真实 CLI 0.11.6 操作计划已验证**：在临时账本副本上从已成功的《青花瓷·中华田园犬》任务发起 `texture` 与 `convert` 报价，均返回 `costKind:"unknown"`、`estimatedCredits:null` 与正确 `taskType`（`texture_model` / `convert_model`），且只执行 dry-run；同样方式确认 `decimate`、`uv` 的 `make <glb> --then … --dry-run` 计划可用。此次未提交任何真实处理任务、未消耗积分。
- **真实 CLI 0.11.6 区分绑定与动画**：同一临时账本从已成功模型发起 `rig-check` 报价，返回 `costKind:"free"`、`estimatedCredits:0`、`taskType:"animate_prerigcheck"`；发起 `rig` 报价（`quadruped`、`outFormat:"fbx"`）返回 `costKind:"unknown"`、`estimatedCredits:null`、`taskType:"animate_rig"`，并把默认 rig 模型解析为 `v2.5-20260210`、产物声明为 FBX。也直接用 CLI 验证了 `make <rig task id> --then retarget:preset:walk --dry-run` 的任务类型 `animate_retarget` 与 `make <glb> --then rig-check,rig,retarget:preset:walk --dry-run` 的链式计划；由于没有已成功的真实 rig 任务，`retarget` 的 Host 全流程只用 mock 验证，没有为测试付费创建 rig 任务。此次没有提交任何绑定/动画任务，也没有消耗积分。
- **真实 CLI 0.11.6 分割计划已验证**：在临时账本从已成功模型发起 `segment` 报价，返回 `costKind:"unknown"`、`taskType:"mesh_segmentation"`，计划包含 import + mesh_segmentation；`smartsegment` 报价返回 `costKind:"estimated"`、`estimatedCredits:55`、`costSource:"official-docs"`、`taskType:"smartsegment_model"`、`planSummary.dryRun:false`，没有调用 `mesh smartsegment` 付费命令。用普通生成任务请求 `complete` 被本地以 `INVALID_SOURCE_TASK` 拒绝，没有调用 CLI。直接用 `make <glb> --then segment,complete --dry-run` 验证了 `mesh_segmentation` → `mesh_completion` 的链式计划，`make <glb> --then complete --dry-run` 被 CLI 拒绝（complete 只接受分割任务）。由于没有真实的 `mesh_segmentation` 任务，`complete` 的 Host 全流程和 `smartsegment` 的提交/下载只用 mock 验证；此次未提交任何分割/补洞/智能分割任务，未消耗积分。
- 客户端 `client.js` 已通过语法检查与离线注册检查；真实 DSH 页面已记录 `apply-ready`（`conversation.input.dock`、`gongch-3d-viewer`），Host 的 `boot-diag.json` 也确认该包进入 client-modules boot graph。已用免费验证报价在真实窗口确认悬浮卡可见、可展开详情、可关闭且热重载后仍在；诊断写入 `<stateDir>/client-diag.jsonl` 与 `<stateDir>/boot-diag.json`。

## 已知边界 / 下一阶段

- `@gongch/dsh-tripo3d-creator` bundle 及其 `gongch-tripo3d-creator` preset 需要在 DSH 中安装并启用。客户端 bundle 首次安装或更新后需要重新加载/重启 DSH 才会在页面里挂载；与官方 `@vastai/tripo-dsh` 没有依赖关系。
- 已接入 `generate`（文生 3D、单图、2–4 视图多图）与 `texture / convert / decimate / uv / rig-check / rig / retarget / segment / complete / smartsegment`。2D 前置（文生图/图生图/多视图/splat/编辑多视图）、批量任务和多步骤 `make --then` 复杂流水线仍未封装，后续按阶段复用同一 Operation 账本扩展。`retarget` 已支持 1–5 个动画，但每个报价仍只对应一个最终任务；还没有把多个独立任务合并成一条可回放流水线。
- 分割/补洞/智能分割的首版边界：`segment` 暂未开放 `ref_image`、`segmentation_mode=color`、`prompt`；`complete` 暂未开放 `part_names` 子集补洞；`smartsegment` 目前只支持 model 管线（GLB 输入），image 管线需要后续 2D 输入能力。`smartsegment` 的 55 积分是官方文档列价而非 CLI dry-run，真正的区域计费/实际扣费以完成任务的 `credits_consumed` 为准。`smartsegment` 返回的内部 `seg_task_id` 已保存到诊断，但还没有直接作为 `complete` 的来源；补洞目前需要账本中存在独立成功的 `segment` 任务。
- Host UI 服务自动轮询后台（1500ms 默认），但仅操作本机内存账本并短轮询 tripo CLI；未实现 SSE/WebSocket。客户端悬浮卡在活动状态约每 900ms 读取一次 `/dock`，终态降为约 2600ms，直到用户关闭或换一个更新的报价。
- GLB 姿态修正尚未做成自动步骤；多视图原始 GLB 可能需要轴向校验/后处理。参考图缺失背面警告已实现，但无法自动验证未提供视角的质量。
- 估价是 CLI 本地 dry-run 的清单价，不代表服务端内容审核已通过；实际以成功任务的 `credits_consumed` 为准。
- DSH 沙箱若阻止 CLI 写用户目录/执行，需由未来 Host 适配层处理权限或凭据存储；本 CLI 在普通 shell 下验证。

## License

从 **v1.1.0** 起，本项目以 **GNU Affero General Public License v3.0 only（AGPL-3.0-only）** 发布，© 2026 Gongch。完整条款见 [LICENSE](LICENSE)。

- 分发修改版时，必须保留版权、作者、许可证和来源声明，明确标注已作修改，并按 AGPL-3.0 提供相应源代码。
- 修改后通过网络向用户提供服务时，也须向这些用户提供对应源代码的获取方式（AGPL 第 13 条）。
- AGPL 允许修改、fork 和再分发，但不得去掉作者与来源后把代码说成自己的原创。本项目的名称、图标和作者标识用于表明来源，详见[品牌与署名规则](TRADEMARK.md)。
- **v1.0.0 曾按 MIT 发布**，但已于 2026-12-29 下架；公开仓库和 Release 不再提供该版本，已分发的副本仍可按 MIT 使用，许可证不能追溯变更。v1.0.0 不包含本页所述的新许可条款。
- 许可证保护的是具体代码，不能阻止他人独立实现相似功能。

第三方组件和商标声明见 [NOTICE](NOTICE)。

问题反馈：[GitHub Issues](https://github.com/gongchunhui2018/dsh-tripo3d-creator/issues)
