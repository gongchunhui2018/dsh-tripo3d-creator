/*
 * @gongch/Tripo3D Creator — original project: https://github.com/gongchunhui2018/dsh-tripo3d-creator
 * Copyright (C) 2026 Gongch
 * SPDX-License-Identifier: AGPL-3.0-only
 */
/**
 * DSH Host half for Tripo CLI Workbench.
 *
 * - Registers five agent tools whose results persist as tiny {quoteId, taskId} metadata;
 *   their chat cards poll the authenticated local HTTP bridge for live ledger state.
 * - Serves the generated GLB preview inside the right Browser sidebar from a loopback-only
 *   DSH webServer route with the same origin/auth fence as other local plugins.
 * - Keeps the phase-1 Workbench state machine as the single source of truth.
 */
import { appendFileSync, createReadStream, readFileSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Ledger } from './src/ledger.js'
import { TripoRunner } from './src/tripo-runner.js'
import { WorkbenchService } from './src/ui-service.js'
import { summarizeOperationParams } from './src/operations.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROUTE_PREFIX = '/plugin-tripo-wb'
const MAX_JSON_BYTES = 64 * 1024
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const VIEWER_MIME = {
  '.js': 'text/javascript; charset=utf-8', '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
}
// Relative to the /plugin-tripo-wb/assets/ URL prefix. three/* maps to vendor/three/* on disk.
const STATIC_FILES = new Set([
  'viewer.js', 'viewer.html', 'tripo-logo-mark.svg',
  'three/build/three.module.js', 'three/build/three.core.js',
  'three/examples/jsm/loaders/GLTFLoader.js', 'three/examples/jsm/utils/BufferGeometryUtils.js',
  'three/examples/jsm/utils/SkeletonUtils.js', 'three/examples/jsm/controls/OrbitControls.js',
  'three/examples/jsm/environments/RoomEnvironment.js', 'three/LICENSE',
])

export const name = 'gongch-tripo3d-creator-dsh'
export const inject = ['tools', 'skills', 'webServer', 'connection', 'workingDirectory']

function normalizeConfig(config = {}) {
  const rawDir = typeof config.stateDir === 'string' ? config.stateDir.trim() : ''
  return {
    stateDir: rawDir ? (rawDir.startsWith('~') ? path.join(homedir(), rawDir.slice(1)) : path.resolve(rawDir)) : path.join(homedir(), '.dsh', 'tripo-cli-workbench'),
    pollMs: Number.isFinite(Number(config.pollMs)) && Number(config.pollMs) >= 500 ? Number(config.pollMs) : 1500,
    autoPoll: config.autoPoll !== false,
    tripoBinary: typeof config.tripoBinary === 'string' && config.tripoBinary.trim() ? config.tripoBinary.trim() : (process.env.TRIPO_WB_TRIO_BIN || 'tripo'),
  }
}

function sendJson(res, status, payload) {
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(JSON.stringify(payload))
}

async function readJson(req, limit = MAX_JSON_BYTES) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) throw Object.assign(new Error('request body too large'), { status: 413 })
    chunks.push(chunk)
  }
  if (!size) return {}
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { throw Object.assign(new Error('request body must be JSON'), { status: 400 }) }
}

function sameOrigin(origin, host) {
  if (!origin) return true
  try { return new URL(origin).host === host } catch { return false }
}

function textResult(value) {
  return [{ type: 'text', text: typeof value?.text === 'string' ? value.text : JSON.stringify(value ?? {}, null, 2) }]
}

function cleanError(error) {
  return { ok: false, error: { code: error?.code || 'ERROR', message: error?.message || String(error), details: error?.details ?? null } }
}

function errorText(result) {
  if (!result || result.ok !== false) return null
  const e = result.error
  if (typeof e === 'string') return e
  if (!e) return result.message || '操作失败'
  const details = e.details?.provider ? ` request_id=${e.details.provider.requestId || '—'} api_code=${e.details.provider.apiCode ?? '—'}` : ''
  return `${e.code ? `[${e.code}] ` : ''}${e.message || '操作失败'}${details}`
}

function quoteMeta(_args, value) {
  return { version: 1, kind: 'quote', quoteId: value?.quote?.quoteId ?? value?.quoteId ?? null, ok: value?.ok !== false, autoOpen: true }
}
function workMeta(args, value) {
  return { version: 1, kind: 'work', quoteId: value?.quoteId ?? value?.quote?.quoteId ?? args?.quoteId ?? null, taskId: value?.taskId ?? value?.task?.taskId ?? args?.taskId ?? null, ok: value?.ok !== false }
}

function toolOutput(presentationMeta) {
  return { schema: { type: 'object', additionalProperties: true }, render: (_args, value) => textResult(value), presentationMeta }
}

function fallbackText(value) {
  if (value?.ok === false) return `操作未完成\n${errorText(value) || ''}`
  const q = value?.quote
  if (q) {
    const cost = q.costKind === 'unknown' ? '费用未预估' : q.costKind === 'free' ? '免费' : `${q.estimatedCredits} 积分`
    const operation = q.operation && q.operation !== 'generate'
    if (operation) {
      const operationLabel = q.operationLabel || q.operation
      if (q.needsLogin) return `已生成未登录「${operationLabel}」操作预估：${cost} · 报价ID ${q.quoteId}。请在任务条里选择中国大陆/海外并登录 Tripo；登录成功会自动重新估价。不要调用 tripo_wb_submit。`
      const unknownNote = q.costKind === 'unknown'
        ? ' Tripo CLI 未返回该操作的估价；提交前仍会显示 DSH 原生审批，实际费用以任务结算为准。'
        : ''
      const docsNote = q.costSource === 'official-docs'
        ? (q.costKind === 'free'
            ? ' Tripo 官方文档标注该操作为免费。'
            : ` Tripo 官方文档列价 ${q.estimatedCredits} 积分；该命令没有 dry-run，实际费用以任务结算为准。`)
        : ''
      return `已生成「${operationLabel}」操作报价：${cost} · 报价ID ${q.quoteId}。${unknownNote}${docsNote}`
    }
    return q.needsLogin
      ? `已生成未登录免费预估：${q.estimatedCredits} 积分 · ${q.model} · 报价ID ${q.quoteId}。请在任务条里选择中国大陆/海外并登录 Tripo；登录成功会自动重新估价。不要调用 tripo_wb_submit。`
      : `已生成免费报价：${q.estimatedCredits} 积分 · ${q.model} · 报价ID ${q.quoteId}`
  }
  const t = value?.task
  if (t) return `Tripo 任务 ${t.taskId} · ${t.status}${Number.isFinite(t.progress) ? ` · ${t.progress}%` : ''}`
  return JSON.stringify(value ?? {}, null, 2)
}

function quoteTitle(quote) {
  const name = String(quote?.displayName || quote?.name || '').trim()
  if (name && !/^tripo-wb-[0-9a-f]{8}$/i.test(name)) return name.replace(/[-_]+/g, ' ')
  const prompt = quote?.input?.kind === 'text' ? String(quote.input.prompt ?? '').trim() : ''
  if (prompt) return prompt.length > 28 ? `${prompt.slice(0, 28)}…` : prompt
  return '3D 模型'
}

function operationSummaryZh(quote) {
  return summarizeOperationParams(quote.operation, quote.operationParams ?? {}).map(([key, value]) => `${key} ${value}`).join('、')
}

function operationSummaryEn(quote) {
  const params = quote.operationParams ?? {}
  if (quote.operation === 'texture') return `texture quality ${params.textureQuality}, PBR ${params.pbr ? 'on' : 'off'}`
  if (quote.operation === 'convert') return `format ${params.format}${params.fbxPreset ? `, FBX preset ${params.fbxPreset}` : ''}`
  if (quote.operation === 'decimate') return `face limit ${params.faceLimit ?? 'auto'}, quad ${params.quad ? 'on' : 'off'}, bake ${params.bake ? 'on' : 'off'}`
  if (quote.operation === 'uv') return `bake ${params.bake ? 'on' : 'off'}`
  if (quote.operation === 'rig-check') return 'riggability and recommended body type'
  if (quote.operation === 'rig') return `rig type ${params.rigType}, rig model ${params.model}${params.spec ? `, spec ${params.spec}` : ''}, output ${String(params.outFormat).toUpperCase()}`
  if (quote.operation === 'retarget') return `${(params.animations ?? []).length} animation(s): ${(params.animations ?? []).join(', ')}${params.animateInPlace ? ', in place' : ''}, output ${String(params.outFormat).toUpperCase()}`
  if (quote.operation === 'segment') return `granularity ${params.granularity}, split by connectivity ${params.splitByConnectivity ? 'on' : 'off'}`
  if (quote.operation === 'complete') return `completion mode ${params.completionMode}`
  if (quote.operation === 'smartsegment') return `${params.segType} pipeline, granularity ${params.granularity}${params.hint ? `, hint: ${params.hint}` : ''}`
  return ''
}

const tools = [
  {
    name: 'tripo_wb_account',
    description: 'Read the active Tripo developer API wallet used by tripo-cli: region, profile, masked key, available/frozen API credits. Read-only. This is not the Tripo Studio subscription wallet. When it reports not logged in, do not stop: tripo_wb_quote still returns a free local estimate (needsLogin=true) and the dock offers the Tripo login flow.',
    parameters: { type: 'object', additionalProperties: false, properties: { profile: { type: 'string' } } },
    output: toolOutput(() => ({ version: 1, kind: 'account' })),
    async execute(args, exec, { service }) {
      try { const account = await service.refreshAccount({ profile: args?.profile }); return { ok: true, account, text: `Tripo API 余额 ${account.balance}（冻结 ${account.frozen}）· ${account.region}/${account.profile}` } } catch (error) { return cleanError(error) }
    },
  },
  {
    name: 'tripo_wb_quote',
    description: 'Create a FREE Tripo quote using a local dry-run. It also works before login: the quote has needsLogin=true and the dock offers a Tripo login flow; after login it is re-priced automatically. For generation pass prompt, or front (single image), or 2–4 explicit view images via front/left/back/right. For processing an existing succeeded ledger task pass operation texture/convert/decimate/uv/rig-check/rig/retarget/segment/complete/smartsegment, sourceTaskId and operation-specific params. rig-check is a free diagnostic that reports riggable and recommended rig_type; rig requires an explicit rigType (run rig-check first); retarget requires a succeeded rig task as sourceTaskId and 1–5 preset animations; complete requires a succeeded mesh_segmentation task as sourceTaskId; segment splits a downloaded model; smartsegment currently supports only the model pipeline (GLB source) and has no dry-run, so its quote uses the official documented list price. Never spends credits. The DSH dock card lets the user edit generation model, texture and PBR (each change re-estimates for free and gets a new quoteId), then click Confirm to fill the composer with the exact quoteId. Processing-operation quotes keep their source and params, and generally have costKind=unknown when Tripo CLI returns no numeric estimate; unknown is never treated as free or zero. rig-check is the documented free exception; smartsegment uses costSource="official-docs". It never sends or charges. After this tool, show the quote briefly and wait for the user message before tripo_wb_submit. Do not call tripo_wb_submit for needsLogin=true.',
    parameters: {
      type: 'object', additionalProperties: false,
      properties: {
        operation: { type: 'string', enum: ['generate', 'texture', 'convert', 'decimate', 'uv', 'rig-check', 'rig', 'retarget', 'segment', 'complete', 'smartsegment'], description: 'Operation to quote. Default generate. texture/convert/decimate/uv/rig-check/rig/segment require a succeeded task with a downloaded model; retarget requires a succeeded animate_rig task; complete requires a succeeded mesh_segmentation task; smartsegment currently requires a downloaded source GLB.' },
        sourceTaskId: { type: 'string', description: 'Previously succeeded Tripo task UUID in this ledger; its downloaded model becomes the processing input.' },
        params: {
          type: 'object', additionalProperties: true,
          description: 'Operation parameters. texture: textureQuality (fast/standard/detailed/extreme), pbr, textureAlignment, texturePrompt, textureModel. convert: format (required GLTF/USDZ/FBX/OBJ/STL/3MF), faceLimit, textureSize, textureFormat, quad, flattenBottom, fbxPreset, exportOrientation, scaleFactor, pivotToCenterBottom, exportVertexColors. decimate: faceLimit, model (v3.0/v2.0/v1.0), quad, bake, smartUv. uv: bake, exportOrientation. rig-check: none. rig: rigType (required: biped/quadruped/hexapod/octopod/avian/serpentine/aquatic/others), model (v3.0/v2.5/v1.0, optional), spec (biped only: tripo/mixamo/actorcore/unity/unreal/vrm), outFormat (glb/fbx). retarget: animations (array of 1–5 names such as preset:walk; alias animation), outFormat (glb/fbx), animateInPlace (boolean). segment: granularity (simple/balanced/detailed), splitByConnectivity (boolean). complete: completionMode (ai_completion/quick_cap). smartsegment: segType (currently only model), granularity (coarse/medium/fine), hint (optional text).',
        },
        prompt: { type: 'string', description: 'Original text-to-3D prompt (max 1000 chars). Omit when supplying images.' },
        front: { type: 'string', description: 'Front/only reference image path (single image or multi-view).' },
        left: { type: 'string', description: 'Optional left reference image for multi-view.' },
        back: { type: 'string', description: 'Optional back reference image for multi-view; strongly recommended for real-object fidelity.' },
        right: { type: 'string', description: 'Optional right reference image for multi-view.' },
        model: { type: 'string', enum: ['tripo-v3.1', 'tripo-v3.5', 'tripo-p2'], description: 'Explicit Tripo model, default tripo-v3.1.' },
        texture: { type: 'boolean', description: 'Generate textures (default true). PBR implies texture=true.' },
        pbr: { type: 'boolean', description: 'Generate PBR material maps (default false). Setting true also enables texture.' },
        name: { type: 'string', description: 'Optional short asset name.' },
        outDir: { type: 'string', description: 'Optional workspace-relative output directory for completed artifacts.' },
        profile: { type: 'string', description: 'Optional existing CLI profile; omitted uses active profile.' },
      },
    },
    output: toolOutput(quoteMeta),
    async execute(args, exec, { service, cwd }) {
      try {
        const operation = args?.operation && args.operation !== 'generate' ? args.operation : null
        const input = operation
          ? { operation, sourceTaskId: args?.sourceTaskId, params: args?.params ?? {}, name: args?.name, outDir: args?.outDir, profile: args?.profile }
          : { prompt: args?.prompt, front: args?.front, left: args?.left, back: args?.back, right: args?.right, model: args?.model || 'tripo-v3.1', texture: args?.texture !== false, pbr: args?.pbr === true, name: args?.name, outDir: args?.outDir, profile: args?.profile }
        const value = await service.quote(input, { cwd, sessionId: exec?.agent?.id })
        value.text = fallbackText(value)
        return value
      } catch (error) { return cleanError(error) }
    },
  },
  {
    name: 'tripo_wb_submit',
    description: 'PAID: submit an existing quote to Tripo through the workbench. When the user sends the card-filled prompt ending with 【模型：…｜贴图：…｜PBR：…｜报价ID：uuid】 or the processing form 【操作：…｜…｜报价ID：uuid】, call this directly with that quoteId (do not re-quote). For operation quotes, keep the source task and params unchanged. Do not edit the prompt/options yourself and keep the old quoteId; if the user manually changed them, ask for a new quote instead. Guest estimates (needsLogin=true) cannot be submitted; the user must complete login in the dock, which automatically re-prices to an account-bound quote before Confirm. Before any call that may spend, this tool requests a one-shot DSH native approval showing the asset/operation, cost and wallet balance. Some processing operations have no numeric CLI estimate: the approval explicitly says the cost is unknown and that the actual charge settles on task completion; it is never shown as free or zero. smartsegment has no dry-run and uses its official documented list price, which the approval labels as such. Only an allowed-once answer submits; rejected, cancelled or unavailable means no task and no charge. Returns accepted with a real task id, rejected with provider error details (terminal, never replay), or uncertain (never resubmit; reconcile).',
    parameters: { type: 'object', additionalProperties: false, required: ['quoteId'], properties: { quoteId: { type: 'string' } } },
    output: toolOutput((args, value) => ({ ...workMeta(args, value), autoOpen: false })),
    async execute(args, exec, { service, approval }) {
      try {
        const quoteId = String(args?.quoteId ?? '')
        if (!UUID_RE.test(quoteId)) return { ok: false, quoteId, error: { code: 'INVALID_QUOTE_ID', message: 'quoteId must be a UUID.' } }
        // Validate expiry, account and balance first, so a doomed quote never
        // pops an approval panel. submit() validates all of it again after approval.
        const preflight = await service.preflightSubmit(quoteId)
        if (!exec?.agent || !approval || typeof approval.request !== 'function') {
          return {
            ok: false, quoteId, status: 'approval_unavailable', approval: 'unavailable', exitCode: 2,
            error: { code: 'APPROVAL_UNAVAILABLE', message: 'The DSH approval channel is unavailable; the quote was not submitted.' },
            text: '未提交、未扣费：当前会话没有可用的 DSH 审批通道。',
          }
        }
        const quote = preflight.quote
        const title = quoteTitle(quote)
        const credits = quote.estimatedCredits
        const balance = preflight.balance
        const isOperation = Boolean(quote.operation && quote.operation !== 'generate')
        const operationLabel = quote.operationLabel || quote.operation || ''
        const costKind = quote.costKind ?? (credits == null ? 'unknown' : credits === 0 ? 'free' : 'estimated')
        const model = quote.requestedModel || quote.model || 'Tripo'
        const texture = quote.texture ? '开启' : '关闭'
        const pbr = quote.pbr ? '开启' : '关闭'
        const textureEn = quote.texture ? 'on' : 'off'
        const pbrEn = quote.pbr ? 'on' : 'off'
        const sourceTaskId = quote.sourceTaskId || quote.input?.taskId || ''
        const paramZh = isOperation ? operationSummaryZh(quote) : ''
        const paramEn = isOperation ? operationSummaryEn(quote) : ''
        const reasonParams = isOperation && paramEn ? ` Parameters: ${paramEn}.` : ''
        const targetZh = isOperation
          ? `对「${title}」（来源任务 ${sourceTaskId}）执行「${operationLabel}」${paramZh ? `；参数：${paramZh}` : ''}`
          : `使用 ${model}（贴图${texture}，PBR ${pbr}）生成「${title}」`
        const targetEn = isOperation
          ? `run “${operationLabel}” on “${title}”${paramEn ? ` (${paramEn})` : ''} (source task ${sourceTaskId})`
          : `generate “${title}” with ${model} (texture ${textureEn}, PBR ${pbrEn})`
        const docsPrice = isOperation && costKind === 'estimated' && quote.costSource === 'official-docs'
        const docsFree = isOperation && costKind === 'free' && quote.costSource === 'official-docs'
        let reason
        let zh
        let en
        if (costKind === 'unknown') {
          const costZh = 'Tripo CLI 未返回该操作的估价（费用未预估），不会按 0 积分或免费处理；实际费用以任务结算为准。'
          const costEn = 'Tripo CLI returned no numeric estimate for this operation (cost unknown); it is not treated as zero or free, and the actual charge settles when the task completes.'
          reason = `Authorize one Tripo ${isOperation ? `operation (${quote.operation})` : 'generation'}: quote ${quoteId}, ${isOperation ? `source task ${sourceTaskId}` : `model ${model}, texture ${textureEn}, PBR ${pbrEn}`}, estimated cost unknown, balance ${balance}, asset ${title}.${reasonParams} ${costEn}`
          zh = `${costZh}确认${targetZh}？当前 API 余额 ${balance}；仍须点击“允许一次”，仅提交一次。`
          en = `${costEn} Authorize this operation: ${targetEn}? Balance ${balance}; this is a one-shot approval.`
        } else if (costKind === 'free') {
          reason = `Authorize one free Tripo ${isOperation ? `operation (${quote.operation})` : 'generation'}: quote ${quoteId}, ${isOperation ? `source task ${sourceTaskId}` : `model ${model}, texture ${textureEn}, PBR ${pbrEn}`}, cost 0 API credits, balance ${balance}, asset ${title}.${reasonParams}`
          zh = `确认执行免费操作：${targetZh}${docsFree ? '（Tripo 官方文档标注免费）' : ''}？API 余额 ${balance}，本次不扣积分。`
          en = `Run the free operation: ${targetEn}${docsFree ? ' (documented as free by Tripo)' : ''}? Balance ${balance}; no credits are charged.`
        } else {
          if (docsPrice) {
            reason = `Authorize one Tripo operation (${quote.operation}): quote ${quoteId}, source task ${sourceTaskId}, documented list price ${credits} API credits (this command has no dry-run), balance ${balance}, asset ${title}.${reasonParams}`
            zh = `确认按 Tripo 官方文档列价 ${credits} 积分，${targetZh}？该命令没有 dry-run，实际费用以任务结算为准；当前 API 余额 ${balance}，成功后按实扣结算，失败自动退款。`
            en = `Authorize ${credits} API credits at the Tripo documented list price to ${targetEn}? This command has no dry-run; the actual charge settles on completion. Balance ${balance}; failed tasks are refunded.`
          } else {
            reason = isOperation
              ? `Authorize one Tripo operation (${quote.operation}): quote ${quoteId}, source task ${sourceTaskId}, estimated ${credits} API credits, balance ${balance}, asset ${title}.${reasonParams}`
              : `Authorize one Tripo generation: quote ${quoteId}, model ${model}, texture ${textureEn}, PBR ${pbrEn}, estimated ${credits} API credits, balance ${balance}, asset ${title}.`
            zh = `确认花费 ${credits} 积分，${targetZh}？API 余额 ${balance}，成功预计剩余 ${balance - credits}；失败自动退款。`
            en = `Spend ${credits} API credits to ${targetEn}? Balance ${balance} → about ${balance - credits}; failed tasks are refunded.`
          }
        }
        const approvalOutcome = await approval.request({
          agent: exec.agent,
          toolName: 'tripo_wb_submit',
          callId: exec.callId,
          reason,
          displayReason: { zh, en },
          signal: exec.signal,
        })
        if (approvalOutcome !== 'allowed-once') {
          const code = approvalOutcome === 'rejected' ? 'USER_REJECTED' : approvalOutcome === 'cancelled' ? 'APPROVAL_CANCELLED' : 'APPROVAL_UNAVAILABLE'
          const message = approvalOutcome === 'rejected' ? '未获批准：未提交，未扣费。报价仍保留到有效期结束。' : approvalOutcome === 'cancelled' ? '审批已取消：未提交，未扣费。报价仍保留到有效期结束。' : '审批通道不可用：未提交，未扣费。'
          return { ok: false, quoteId, status: 'not_submitted', approval: approvalOutcome, exitCode: 2, error: { code, message }, text: message }
        }
        const outcome = await service.submit(quoteId)
        const value = { ...outcome.payload, exitCode: outcome.exitCode, quoteId, approval: approvalOutcome }
        value.text = outcome.payload.status === 'accepted' ? `已受理：任务 ${outcome.payload.taskId}` : outcome.payload.status === 'rejected' ? `Tripo 明确拒绝（${outcome.payload.error?.category}），未创建任务、未扣费：${outcome.payload.error?.message || ''}` : '提交结果不确定：不要重交，运行 tripo_wb_reconcile 对账。'
        return value
      } catch (error) { return { ...cleanError(error), quoteId: args?.quoteId } }
    },
  },
  {
    name: 'tripo_wb_status',
    description: 'Read/update one Tripo task in the workbench ledger by task UUID (read-only toward Tripo). The DSH Host also polls active tasks automatically, so do not call this in a repeated visible loop merely to animate a card.',
    parameters: { type: 'object', additionalProperties: false, required: ['taskId'], properties: { taskId: { type: 'string' } } },
    output: toolOutput((args, value) => ({ ...workMeta(args, value), autoOpen: false })),
    async execute(args, exec, { service }) {
      try { const taskId = String(args?.taskId ?? ''); if (!UUID_RE.test(taskId)) return { ok: false, taskId, error: { code: 'INVALID_TASK_ID', message: 'taskId must be a UUID.' } }; const outcome = await service.sync(taskId); const task = outcome.payload.synced?.[0] ?? service.snapshot({ taskId }).task; const diag = task?.diagnostics; const diagText = diag?.riggable === true ? ` · 可绑定${diag.rigType ? ` · 推荐 ${diag.rigType}` : ''}` : diag?.riggable === false ? ' · 不可绑定' : ''; const partsText = Array.isArray(diag?.parts) && diag.parts.length ? ` · 分件：${diag.parts.join('、')}` : ''; return { ...outcome.payload, exitCode: outcome.exitCode, taskId, task, quoteId: task?.quoteId, text: task ? `任务 ${taskId.slice(0, 8)} · ${task.status}${Number.isFinite(task.progress) ? ` · ${task.progress}%` : ''}${diagText}${partsText}` : '未取得任务状态' } } catch (error) { return cleanError(error) }
    },
  },
  {
    name: 'tripo_wb_reconcile',
    description: 'Reconcile an uncertain Tripo submission against account usage. Never submits or retries generation. It links exactly one newly visible matching task to the quote; zero candidates stays uncertain; multiple candidates require manual inspection.',
    parameters: { type: 'object', additionalProperties: false, required: ['quoteId'], properties: { quoteId: { type: 'string' } } },
    output: toolOutput((args, value) => ({ ...workMeta(args, value), autoOpen: true })),
    async execute(args, exec, { service }) {
      try { const quoteId = String(args?.quoteId ?? ''); if (!UUID_RE.test(quoteId)) return { ok: false, quoteId, error: { code: 'INVALID_QUOTE_ID', message: 'quoteId must be a UUID.' } }; const outcome = await service.reconcile(quoteId); const value = { ...outcome.payload, exitCode: outcome.exitCode, quoteId }; value.text = value.recovered ? `已从账户用量恢复任务 ${value.task?.taskId}` : `仍不确定：${value.message || '不要重交'}`; return value } catch (error) { return { ...cleanError(error), quoteId: args?.quoteId } }
    },
  },
  {
    name: 'tripo_wb_download',
    description: 'Download and validate artifacts of a successful Tripo task to the workspace. Does not regenerate. Generation requires a valid GLB; processing tasks may produce GLTF/FBX/OBJ/STL/USDZ/3MF and expose primaryPath plus modelPath only when a valid GLB exists. rig-check is diagnostic and has no files to download; its riggable/rig_type result is on task.diagnostics. Detects preview MIME/extension mismatches and writes a corrected byte-identical alias. Active successful tasks are also auto-downloaded by the DSH Host.',
    parameters: { type: 'object', additionalProperties: false, required: ['taskId'], properties: { taskId: { type: 'string' }, outDir: { type: 'string' } } },
    output: toolOutput((args, value) => ({ ...workMeta(args, value), autoOpen: false })),
    async execute(args, exec, { service }) {
      try { const taskId = String(args?.taskId ?? ''); if (!UUID_RE.test(taskId)) return { ok: false, taskId, error: { code: 'INVALID_TASK_ID', message: 'taskId must be a UUID.' } }; const value = await service.download(taskId, { outDir: args?.outDir }); value.text = `产物已保存：${value.primaryPath ?? value.modelPath}（实扣 ${value.actualCredits ?? '—'} 积分）`; return { ...value, taskId } } catch (error) { return { ...cleanError(error), taskId: args?.taskId } }
    },
  },
]

function parseSkill() {
  const raw = readFileSync(path.join(HERE, 'skills', 'tripo-cli-workbench', 'SKILL.md'), 'utf8')
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/)
  if (!match) throw new Error('tripo-cli-workbench skill frontmatter missing')
  const description = match[1].split(/\r?\n/).find(line => line.startsWith('description:'))?.slice('description:'.length).trim()
  return { name: 'tripo-cli-workbench', description, content: raw.slice(match[0].length) }
}

function contentTypeFor(file) { return VIEWER_MIME[path.extname(file).toLowerCase()] || 'application/octet-stream' }

async function serveFile(res, file, { cache = 'no-store', downloadName } = {}) {
  const info = await stat(file)
  res.statusCode = 200
  res.setHeader('content-type', contentTypeFor(file))
  res.setHeader('content-length', String(info.size))
  res.setHeader('cache-control', cache)
  if (downloadName) res.setHeader('content-disposition', `attachment; filename="${downloadName.replace(/["\r\n]/g, '')}"`)
  const stream = createReadStream(file)
  stream.on('error', () => { if (!res.headersSent) { res.statusCode = 500; res.end() } else res.destroy() })
  stream.pipe(res)
}

export function apply(ctx, rawConfig = {}) {
  const config = normalizeConfig(rawConfig)
  const env = process.env
  const runner = new TripoRunner({ binary: config.tripoBinary, env, cwd: process.cwd() })
  const bootDiagTimer = setTimeout(() => {
    try {
      const clientModules = typeof ctx.get === 'function' ? ctx.get('clientModules') : undefined
      const graph = clientModules?.graph?.()
      const relevant = (graph?.entries ?? []).filter(entry => /gongch|tripo/i.test(entry.id))
      const batches = (graph?.batches ?? []).filter(batch => batch.entries.some(id => /gongch|tripo/i.test(id)))
      appendFileSync(path.join(config.stateDir, 'boot-diag.json'), `${JSON.stringify({ at: new Date().toISOString(), hasClientModules: Boolean(clientModules), clientPath: clientModules?.clientPath?.('@gongch/dsh-tripo3d-creator') ?? null, entryCount: graph?.entries?.length ?? null, entries: relevant, batches })}\n`)
    } catch (error) {
      try { appendFileSync(path.join(config.stateDir, 'boot-diag.json'), `${JSON.stringify({ at: new Date().toISOString(), error: String(error?.stack || error) })}\n`) } catch {}
    }
  }, 1500)
  bootDiagTimer.unref?.()
  ctx.effect(() => () => clearTimeout(bootDiagTimer), 'gongch-tripo3d-creator-dsh: boot diagnostic timer')
  const ready = Ledger.open(config.stateDir).then((ledger) => {
    const service = new WorkbenchService({ ledger, stateDir: config.stateDir, runner, cwd: process.cwd(), env, pollMs: config.pollMs, autoPoll: config.autoPoll })
    service.start()
    return service
  })
  ready.catch(error => console.error('[tripo-cli-workbench] initialization failed', error))
  ctx.effect(() => () => { ready.then(service => service.stop()).catch(() => {}) }, 'tripo-cli-workbench: stop task worker')

  const connection = typeof ctx.get === 'function' ? ctx.get('connection') : ctx.connection
  const rejected = (req, res) => {
    if (!sameOrigin(req.headers.origin, req.headers.host)) { sendJson(res, 403, { ok: false, error: { code: 'CROSS_ORIGIN', message: 'cross-origin requests are not allowed' } }); return true }
    const rejection = connection && typeof connection.requestRejection === 'function' ? connection.requestRejection(req) : undefined
    if (rejection !== undefined) { res.statusCode = rejection; res.end(); return true }
    return false
  }

  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix', path: ROUTE_PREFIX,
    handler: async (req, res) => {
      if (rejected(req, res)) return
      const url = new URL(req.url ?? '/', 'http://localhost')
      const route = url.pathname.slice(ROUTE_PREFIX.length).replace(/^\/+/, '')
      try {
        const service = await ready
        if (req.method === 'GET') {
          if (route === 'viewer') { await serveFile(res, path.join(HERE, 'assets', 'viewer.html')); return }
          if (route.startsWith('assets/')) {
            const rel = route.slice('assets/'.length)
            if (!STATIC_FILES.has(rel)) { sendJson(res, 404, { ok: false, error: { code: 'NOT_FOUND', message: 'asset not found' } }); return }
            const file = rel.startsWith('three/') ? path.resolve(HERE, 'vendor', rel) : path.resolve(HERE, 'assets', rel)
            const info = await stat(file).catch(() => null)
            if (!info?.isFile()) { sendJson(res, 404, { ok: false, error: { code: 'NOT_FOUND', message: 'asset not found' } }); return }
            await serveFile(res, file, { cache: rel.startsWith('vendor/') ? 'private, max-age=86400' : 'no-store' })
            return
          }
          if (route === 'state') {
            const quoteId = url.searchParams.get('quoteId') || undefined
            const taskId = url.searchParams.get('taskId') || undefined
            if ((quoteId && !UUID_RE.test(quoteId)) || (taskId && !UUID_RE.test(taskId))) { sendJson(res, 400, { ok: false, error: { code: 'INVALID_ID', message: 'invalid quoteId/taskId' } }); return }
            const snap = service.snapshot({ quoteId, taskId })
            sendJson(res, snap.ok ? 200 : 404, snap)
            return
          }
          if (route === 'dock') {
            const sessionId = url.searchParams.get('sessionId') || ''
            if (!sessionId || sessionId.length > 200 || /[\u0000-\u001f\u007f]/.test(sessionId)) { sendJson(res, 400, { ok: false, error: { code: 'INVALID_SESSION_ID', message: 'invalid sessionId' } }); return }
            sendJson(res, 200, service.dock(sessionId))
            return
          }
          if (route === 'preview' || route === 'model') {
            const taskId = url.searchParams.get('taskId') || ''
            const task = UUID_RE.test(taskId) ? service.ledger.data.tasks[taskId] : null
            if (!task?.artifacts) { sendJson(res, 404, { ok: false, error: { code: 'NOT_FOUND', message: 'artifact not ready' } }); return }
            let file
            let mime
            if (route === 'model') {
              file = task.artifacts.modelPath
              mime = 'model/gltf-binary'
            } else {
              file = task.artifacts.previewPath
              const record = task.artifacts.files?.find(item => item.path === file)
              mime = record?.actualMime || (file?.endsWith('.webp') ? 'image/webp' : file?.endsWith('.png') ? 'image/png' : 'image/jpeg')
            }
            const info = file ? await stat(file).catch(() => null) : null
            if (!info?.isFile()) { sendJson(res, 410, { ok: false, error: { code: 'ARTIFACT_MISSING', message: 'artifact file is no longer on disk' } }); return }
            res.statusCode = 200
            res.setHeader('content-type', mime)
            res.setHeader('content-length', String(info.size))
            res.setHeader('cache-control', 'private, no-store')
            if (route === 'model' && url.searchParams.get('download') === '1') res.setHeader('content-disposition', `attachment; filename="model-${taskId.slice(0, 8)}.glb"`)
            const stream = createReadStream(file)
            stream.on('error', () => { if (!res.headersSent) { res.statusCode = 500; res.end() } else res.destroy() })
            stream.pipe(res)
            return
          }
          sendJson(res, 404, { ok: false, error: { code: 'NOT_FOUND', message: 'unknown workbench route' } })
          return
        }
        if (req.method === 'POST' && route === 'action') {
          if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) { sendJson(res, 415, { ok: false, error: { code: 'JSON_REQUIRED', message: 'content-type must be application/json' } }); return }
          const body = await readJson(req)
          const action = body?.action
          const quoteId = typeof body?.quoteId === 'string' ? body.quoteId : ''
          const taskId = typeof body?.taskId === 'string' ? body.taskId : ''
          if (action === 'dock-dismiss') {
            if (!UUID_RE.test(quoteId)) { sendJson(res, 400, cleanError({ code: 'INVALID_QUOTE_ID', message: 'quoteId must be a UUID.' })); return }
            try { sendJson(res, 200, await service.dismissDock(quoteId)) } catch (error) { sendJson(res, 404, cleanError(error)) }
            return
          }
          if (action === 'approve') {
            sendJson(res, 403, cleanError({ code: 'NATIVE_APPROVAL_REQUIRED', message: 'Paid submissions are only accepted through tripo_wb_submit and the DSH native approval panel.' }))
            return
          }
          if (action === 'reprice') {
            if (!UUID_RE.test(quoteId)) { sendJson(res, 400, cleanError({ code: 'INVALID_QUOTE_ID', message: 'quoteId must be a UUID.' })); return }
            const changes = {}
            if (typeof body.model === 'string') changes.model = body.model
            if (typeof body.texture === 'boolean') changes.texture = body.texture
            if (typeof body.pbr === 'boolean') changes.pbr = body.pbr
            const result = await service.reprice(quoteId, changes)
            sendJson(res, 200, { ok: true, quote: result.quote })
            return
          }
          if (action === 'login-start' || action === 'login-complete') {
            if (!UUID_RE.test(quoteId)) { sendJson(res, 400, cleanError({ code: 'INVALID_QUOTE_ID', message: 'quoteId must be a UUID.' })); return }
            const region = typeof body.region === 'string' ? body.region : ''
            const result = action === 'login-start'
              ? await service.startLogin(quoteId, region)
              : await service.completeLogin(quoteId, region)
            sendJson(res, 200, result)
            return
          }
          if (action === 'reconcile') {
            if (!UUID_RE.test(quoteId)) { sendJson(res, 400, cleanError({ code: 'INVALID_QUOTE_ID', message: 'quoteId must be a UUID.' })); return }
            const outcome = await service.reconcile(quoteId)
            sendJson(res, 200, { ...outcome.payload, exitCode: outcome.exitCode })
            return
          }
          if (action === 'claim-open') {
            if (!UUID_RE.test(taskId)) { sendJson(res, 400, cleanError({ code: 'INVALID_TASK_ID', message: 'taskId must be a UUID.' })); return }
            sendJson(res, 200, await service.claimOpen(taskId))
            return
          }
          if (action === 'claim-source-preview') {
            if (!UUID_RE.test(quoteId)) { sendJson(res, 400, cleanError({ code: 'INVALID_QUOTE_ID', message: 'quoteId must be a UUID.' })); return }
            sendJson(res, 200, await service.claimSourcePreview(quoteId))
            return
          }
          if (action === 'download') {
            if (!UUID_RE.test(taskId)) { sendJson(res, 400, cleanError({ code: 'INVALID_TASK_ID', message: 'taskId must be a UUID.' })); return }
            try { sendJson(res, 200, { ok: true, ...(await service.download(taskId)) }) } catch (error) { sendJson(res, 200, cleanError(error)) }
            return
          }
          if (action === 'account') { sendJson(res, 200, { ok: true, account: await service.refreshAccount() }); return }
          if (action === 'client-diag') {
            try {
              const entry = { at: new Date().toISOString(), stage: String(body.stage || '').slice(0, 80), info: body.info && typeof body.info === 'object' ? body.info : null }
              appendFileSync(path.join(config.stateDir, 'client-diag.jsonl'), `${JSON.stringify(entry)}\n`, { mode: 0o600 })
            } catch {}
            sendJson(res, 200, { ok: true })
            return
          }
          sendJson(res, 400, cleanError({ code: 'UNKNOWN_ACTION', message: `unknown action: ${action}` }))
          return
        }
        sendJson(res, 405, { ok: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'unsupported method' } })
      } catch (error) {
        const mapped = Number.isInteger(error?.status) ? error.status : ({ QUOTE_NOT_SUBMITTABLE: 409, QUOTE_NOT_FOUND: 404, INSUFFICIENT_BALANCE: 402, ACCOUNT_CHANGED: 403, RECONCILE_NOT_APPLICABLE: 409 }[error?.code]) || ({ 2: 400, 3: 401, 4: 402, 5: 422, 6: 409, 7: 502, 8: 404 })[error?.exitCode] || 500
        if (mapped >= 500) console.error('[tripo-cli-workbench] route error', error?.code || '', error?.message || error)
        sendJson(res, mapped, error?.toJSON ? error.toJSON() : { ok: false, error: { code: error?.code || 'ROUTE_ERROR', message: error?.message || String(error) } })
      }
    },
  }), `tripo-cli-workbench: ${ROUTE_PREFIX}`)

  for (const definition of tools) {
    const tool = {
      ...definition,
      async execute(args, exec) {
        const service = await ready
        const cwd = await (async () => { try { return await ctx.workingDirectory.ensure(exec.agent, exec.signal) } catch { return process.cwd() } })()
        const approval = typeof ctx.get === 'function' ? ctx.get('approval') : ctx.approval
        return definition.execute(args, exec, { service, cwd, approval })
      },
    }
    ctx.effect(() => ctx.tools.register(tool), `tripo-cli-workbench: ${tool.name}`)
  }

  if (ctx.skills && typeof ctx.skills.registerProvider === 'function') {
    const skill = parseSkill()
    const candidate = {
      name: skill.name, description: skill.description,
      invocation: { modelInvocable: true, userInvocable: true }, provider: 'tripo-cli-workbench', source: 'local',
      resourceBase: { kind: 'directory', path: path.join(HERE, 'skills', 'tripo-cli-workbench') },
      path: path.join(HERE, 'skills', 'tripo-cli-workbench', 'SKILL.md'),
      // DSH requires a numeric rank on every listed skill; 600 matches bundled skill providers.
      rank: 600, locator: skill.name,
    }
    const provider = {
      name: 'tripo-cli-workbench',
      list: async () => [candidate],
      // A loaded definition must carry the complete, validated SkillSummary fields
      // (not just the body): source, provider, invocation and rank all originate in list().
      get: async (selected) => selected?.name !== candidate.name ? undefined : {
        name: candidate.name, description: candidate.description, invocation: candidate.invocation,
        source: candidate.source, provider: candidate.provider, resourceBase: candidate.resourceBase,
        path: candidate.path, content: skill.content,
      },
    }
    ctx.effect(() => ctx.skills.registerProvider(() => provider), 'tripo-cli-workbench: mode skill')
  }
}

export const __testing = { normalizeConfig, ROUTE_PREFIX, tools, STATIC_FILES }
