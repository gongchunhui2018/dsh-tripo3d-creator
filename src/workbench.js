/*
 * @gongch/Tripo3D Creator — original project: https://github.com/gongchunhui2018/dsh-tripo3d-creator
 * Copyright (C) 2026 Gongch
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import { createHash, randomUUID } from 'node:crypto'
import { copyFile, mkdir, open, readFile, stat } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import {
  DEFAULT_DOWNLOAD_TIMEOUT_MS, DEFAULT_MODEL, DEFAULT_QUOTE_TTL_MS, DEFAULT_SUBMIT_TIMEOUT_MS,
  EXPECTED_TASK_TYPE, EXIT, PROVIDER_STATUS, QUOTE_STATUS, TASK_STATUS, VIEW_ORDER,
} from './constants.js'
import { WorkbenchError } from './errors.js'
import { structuredCliError } from './tripo-runner.js'
import {
  OPERATION_LABELS, PROCESS_OPERATIONS, REQUIRED_SOURCE_TASK_TYPES, SMARTSEGMENT_CREDITS,
  buildOperationPlanArgsList, buildOperationSubmitArgs, hasOperationDryRun,
  isDiagnosticOperation, isKnownFreeOperation, isTaskInputOperation, normalizeOperationParams,
} from './operations.js'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp'])
const MODEL_INPUT_EXTENSIONS = new Set(['.glb', '.gltf', '.fbx', '.obj', '.stl'])
const MODEL_OUTPUT_EXTENSIONS = new Set(['.glb', '.gltf', '.fbx', '.obj', '.stl', '.usdz', '.3mf'])
const TERMINAL_TASK = new Set([TASK_STATUS.SUCCEEDED, TASK_STATUS.FAILED, TASK_STATUS.CANCELLED])
const TERMINAL_QUOTE = new Set([QUOTE_STATUS.ACCEPTED, QUOTE_STATUS.REJECTED, QUOTE_STATUS.FAILED, QUOTE_STATUS.EXPIRED])
const MIME_BY_EXT = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.glb': 'model/gltf-binary' }
const EXT_BY_MIME = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'model/gltf-binary': '.glb' }

const iso = ms => new Date(ms).toISOString()
const finiteNumber = value => typeof value === 'number' && Number.isFinite(value)
const numeric = value => {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}
const sha256 = text => createHash('sha256').update(text).digest('hex')
export const isTaskId = value => typeof value === 'string' && UUID_RE.test(value)

function safeName(value, fallback) {
  const cleaned = String(value ?? '').trim().replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64)
  return cleaned || fallback
}

async function sniffMime(file) {
  let handle
  try {
    handle = await open(file, 'r')
    const buffer = Buffer.alloc(16)
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0)
    const b = buffer.subarray(0, bytesRead)
    if (b.length >= 4 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png'
    if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
    if (b.length >= 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'image/webp'
    if (b.length >= 4 && b.toString('ascii', 0, 4) === 'glTF') return 'model/gltf-binary'
    return 'application/octet-stream'
  } catch {
    return null
  } finally {
    await handle?.close().catch(() => {})
  }
}

function ensureInside(root, candidate) {
  const rel = relative(resolve(root), resolve(candidate))
  if (!rel || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    throw new WorkbenchError('UNSAFE_ARTIFACT_PATH', `Provider returned an unsafe artifact filename: ${candidate}`)
  }
  return resolve(candidate)
}

export class Workbench {
  constructor({ runner, ledger, stateDir, cwd = process.cwd(), env = process.env, now = () => Date.now(), quoteTtlMs, submitTimeoutMs, downloadTimeoutMs } = {}) {
    if (!runner || !ledger || !stateDir) throw new Error('Workbench needs runner, ledger and stateDir')
    this.runner = runner
    this.ledger = ledger
    this.stateDir = resolve(stateDir)
    this.cwd = resolve(cwd)
    this.env = env
    this.now = now
    this.quoteTtlMs = quoteTtlMs ?? (numeric(env.TRIPO_WB_QUOTE_TTL_MS) || DEFAULT_QUOTE_TTL_MS)
    this.submitTimeoutMs = submitTimeoutMs ?? (numeric(env.TRIPO_WB_SUBMIT_TIMEOUT_MS) || DEFAULT_SUBMIT_TIMEOUT_MS)
    this.downloadTimeoutMs = downloadTimeoutMs ?? (numeric(env.TRIPO_WB_DOWNLOAD_TIMEOUT_MS) || DEFAULT_DOWNLOAD_TIMEOUT_MS)
  }

  profileFlags(profile) { return profile ? ['--profile', profile] : [] }

  runCli(profile, args, options = {}) {
    return this.runner.run(['--json', ...this.profileFlags(profile), ...args], options)
  }

  async account({ profile } = {}) {
    const who = await this.runCli(profile, ['whoami'])
    if (who.spawnError?.code === 'ENOENT' || who.exitCode === 127) {
      throw new WorkbenchError('CLI_UNAVAILABLE', 'tripo-cli was not found. Install it or set TRIPO_WB_TRIO_BIN.')
    }
    if (who.exitCode !== 0 || !who.data || typeof who.data !== 'object') {
      const provider = structuredCliError(who)
      throw new WorkbenchError('ACCOUNT_UNAVAILABLE', 'Could not verify the Tripo CLI account.', { provider }, provider.exitCode === 3 ? EXIT.AUTH : EXIT.ERROR)
    }
    const balanceRun = await this.runCli(profile, ['balance'])
    if (balanceRun.exitCode !== 0 || !balanceRun.data) {
      throw new WorkbenchError('BALANCE_UNAVAILABLE', 'Could not read the Tripo API wallet balance.', { provider: structuredCliError(balanceRun) }, EXIT.NETWORK)
    }
    const balance = numeric(balanceRun.data.balance)
    if (balance === null) throw new WorkbenchError('BALANCE_UNAVAILABLE', 'tripo-cli returned no numeric API balance.', { data: balanceRun.data }, EXIT.NETWORK)
    return {
      region: who.data.region,
      profile: who.data.profile ?? profile ?? null,
      keyMasked: who.data.key ?? null,
      apiBaseUrl: who.data.api_base_url ?? null,
      balance,
      frozen: numeric(balanceRun.data.frozen) ?? numeric(who.data.frozen) ?? 0,
      currency: balanceRun.data.currency ?? who.data.currency ?? null,
      balanceAmount: numeric(balanceRun.data.balance_amount),
      wallet: 'Tripo developer API credits only; Tripo Studio subscriptions are a separate product wallet.',
    }
  }

  /**
   * Missing / invalid CLI login is not fatal for free local pricing.
   * Only auth failures are softened; network and CLI failures still propagate.
   */
  accountProblem(error) {
    if (!(error instanceof WorkbenchError) || error.code !== 'ACCOUNT_UNAVAILABLE' || error.exitCode !== EXIT.AUTH) return null
    const message = String(error.details?.provider?.message ?? '')
    if (/no api key configured/i.test(message)) return { state: 'not-authenticated', message: '尚未登录 Tripo，请选择账号站点完成登录。' }
    if (/profile .* not found/i.test(message)) return { state: 'profile-missing', message: '当前 Tripo CLI 配置的账户不存在，请重新登录。' }
    if (/authentication failed|invalid api key|invalid key|wrong region/i.test(message)) return { state: 'invalid-credentials', message: 'Tripo 登录凭证无效或已失效，请重新登录。' }
    return { state: 'auth-required', message: 'Tripo 登录状态不可用，请重新登录。' }
  }

  async accountOrGuest({ profile } = {}) {
    try { return { account: await this.account({ profile }), auth: null } }
    catch (error) {
      const auth = this.accountProblem(error)
      if (auth) return { account: null, auth }
      throw error
    }
  }

  async quote(options) {
    if (options?.operation && options.operation !== 'generate') return this.quoteProcess(options)
    const { prompt, model = DEFAULT_MODEL, texture = true, pbr = false, name, outDir, profile } = options
    const usePbr = pbr === true
    const useTexture = texture !== false || usePbr
    const displayName = typeof name === 'string' ? name.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) : ''
    const originalRoles = Object.fromEntries(VIEW_ORDER.filter(role => options[role] !== undefined).map(role => [role, options[role]]))
    const roles = Object.keys(originalRoles)
    const hasPrompt = typeof prompt === 'string' ? prompt.trim().length > 0 : prompt !== undefined
    if (!hasPrompt && roles.length === 0) throw new WorkbenchError('INVALID_INPUT', 'Provide --prompt for text-to-3D, or one or more view images: --front, --left, --back, --right.', {}, EXIT.USAGE)
    if (hasPrompt && roles.length > 0) throw new WorkbenchError('INVALID_INPUT', 'Use either --prompt or images, not both.', {}, EXIT.USAGE)
    if (hasPrompt && (typeof prompt !== 'string' || prompt.length > 1000 || prompt.includes('\0'))) throw new WorkbenchError('INVALID_INPUT', 'Prompt must be a non-empty string of at most 1000 characters.', {}, EXIT.USAGE)
    if (roles.length > 0 && !roles.includes('front')) throw new WorkbenchError('INVALID_INPUT', 'Image input needs --front. For multi-view also add --left/--right/--back as available.', {}, EXIT.USAGE)
    for (const [role, file] of Object.entries(originalRoles)) {
      if (typeof file !== 'string' || !file.trim()) throw new WorkbenchError('INVALID_INPUT', `--${role} needs a readable image path.`, {}, EXIT.USAGE)
    }
    if (typeof model !== 'string' || !model.trim()) throw new WorkbenchError('INVALID_INPUT', '--model must be a Tripo model alias or wire id.', {}, EXIT.USAGE)

    const { account, auth } = await this.accountOrGuest({ profile })
    const quoteId = randomUUID()
    const prepared = {}
    const input = hasPrompt ? { kind: 'text', prompt } : { kind: roles.length === 1 ? 'image' : 'multiview', views: [] }
    if (roles.length > 0) {
      const dir = join(this.stateDir, 'inputs', quoteId)
      await mkdir(dir, { recursive: true, mode: 0o700 })
      for (const role of roles) {
        const original = resolve(this.cwd, originalRoles[role])
        let info
        try { info = await stat(original) } catch { throw new WorkbenchError('INVALID_INPUT', `Image for --${role} does not exist: ${original}`, {}, EXIT.USAGE) }
        if (!info.isFile()) throw new WorkbenchError('INVALID_INPUT', `Image for --${role} is not a regular file: ${original}`, {}, EXIT.USAGE)
        const ext = extname(original).toLowerCase()
        if (!IMAGE_EXTENSIONS.has(ext)) throw new WorkbenchError('INVALID_INPUT', `Unsupported image extension for --${role}: ${ext || '(none)'}. Use jpg, jpeg, png or webp.`, {}, EXIT.USAGE)
        // Byte-for-byte copy under a role-hinted filename. No re-encoding, rotation or resizing.
        const target = join(dir, `${role}${ext}`)
        await copyFile(original, target)
        prepared[role] = target
        input.views.push({ role, originalPath: original, preparedPath: target, bytes: info.size, sha256: sha256(await readFile(original)) })
      }
    }

    const quote = {
      quoteId,
      status: QUOTE_STATUS.ESTIMATED,
      operation: 'generate',
      inputKind: input.kind,
      input,
      requestedModel: model,
      model: model,
      wireModel: null,
      texture: useTexture,
      pbr: usePbr,
      name: safeName(name, `tripo-wb-${quoteId.slice(0, 8)}`),
      displayName: displayName || null,
      outDir: outDir ? resolve(this.cwd, outDir) : join(this.cwd, 'tripo-artifacts', quoteId),
      profile: account?.profile ?? (typeof profile === 'string' ? profile : null),
      region: account?.region ?? null,
      keyMasked: account?.keyMasked ?? null,
      apiBaseUrl: account?.apiBaseUrl ?? null,
      estimatedCredits: null,
      pricing: null,
      balanceAtQuote: account?.balance ?? null,
      currency: account?.currency ?? null,
      needsLogin: !account,
      authState: auth?.state ?? null,
      authMessage: auth?.message ?? null,
      createdAt: iso(this.now()),
      expiresAt: iso(this.now() + this.quoteTtlMs),
      warnings: [],
      advisories: [],
    }
    const dry = await this.runCli(quote.profile, this.buildGenerateArgs(quote, { dryRun: true }), { timeoutMs: 60_000 })
    if (dry.spawnError?.code === 'ENOENT' || dry.exitCode === 127) throw new WorkbenchError('CLI_UNAVAILABLE', 'tripo-cli was not found while preparing the quote.')
    if (dry.exitCode !== 0 || dry.data?.valid !== true) {
      const provider = structuredCliError(dry)
      await this.ledger.save().catch(() => {})
      throw new WorkbenchError('INVALID_REQUEST', 'Tripo CLI could not validate this request.', {
        errors: dry.data?.errors ?? [], warnings: dry.data?.warnings ?? [], provider,
      }, dry.exitCode === 2 ? EXIT.USAGE : EXIT.ERROR)
    }
    const estimate = numeric(dry.data.generation_credits_estimate)
    if (estimate === null || estimate <= 0) {
      throw new WorkbenchError('ESTIMATE_UNAVAILABLE', 'No list-price estimate is available for this request; the workbench will not offer an unestimated paid confirmation.', { plan: dry.data }, EXIT.USAGE)
    }
    const step = dry.data.steps?.find(item => item?.payload?.prompt !== undefined || item?.payload?.inputs !== undefined || item?.payload?.input !== undefined) ?? dry.data.steps?.[0]
    quote.estimatedCredits = estimate
    quote.pricing = 'Tripo CLI list price returned by free local dry-run; not a guarantee of acceptance or final charge.'
    quote.wireModel = step?.payload?.model ?? null
    quote.endpoint = step?.endpoint ?? null
    quote.warnings = Array.isArray(dry.data.warnings) ? dry.data.warnings : []
    quote.planSummary = {
      steps: (dry.data.steps ?? []).map(item => ({ name: item.name, endpoint: item.endpoint })),
      deliverables: dry.data.deliverables ?? [],
      costNotes: dry.data.cost_notes ?? [],
    }
    quote.advisories.push('Estimate is computed locally by tripo make --dry-run. Tripo server-side content review can still reject the input at submit; rejection must not be charged.')
    if (account && account.balance < estimate) quote.advisories.push(`API wallet balance ${account.balance} is lower than the ${estimate}-credit estimate. Submission will be blocked locally.`)
    if (input.kind === 'multiview' && !roles.includes('back')) {
      quote.advisories.push('MISSING_BACK_VIEW: no --back image was supplied. Unseen rear surfaces may be reconstructed incorrectly; supply a real back photo before paying when fidelity matters.')
    }
    if (input.kind === 'multiview' && roles.length < 4) {
      const missing = VIEW_ORDER.filter(role => !roles.includes(role))
      quote.advisories.push(`Multi-view coverage is partial; missing view slots: ${missing.join(', ')}. Unseen surfaces are inferred by the provider.`)
    }
    if (input.kind === 'multiview') quote.advisories.push('View roles come from explicit --front/--left/--back/--right flags. The wrapper copies each reference under its role filename; it does not re-encode pixels.')
    this.ledger.data.quotes[quoteId] = quote
    await this.ledger.save()
    return { ok: true, quote: this.publicQuote(quote), account, auth }
  }

  async quoteProcess(options) {
    const { operation, sourceTaskId, params = {}, name, outDir, profile } = options
    if (!PROCESS_OPERATIONS.includes(operation)) throw new WorkbenchError('INVALID_INPUT', `Unsupported operation: ${operation}`, {}, EXIT.USAGE)
    if (!isTaskId(sourceTaskId) || !this.ledger.data.tasks[sourceTaskId]) {
      throw new WorkbenchError('INVALID_INPUT', 'sourceTaskId must be a successful task in this workbench ledger.', {}, EXIT.USAGE)
    }
    const source = this.ledger.data.tasks[sourceTaskId]
    if (source.status !== TASK_STATUS.SUCCEEDED) {
      throw new WorkbenchError('SOURCE_TASK_NOT_READY', `Source task is ${source.status}; only a succeeded task can be processed.`, { taskId: sourceTaskId, status: source.status }, EXIT.TASK)
    }
    const taskInput = isTaskInputOperation(operation)
    const requiredSourceType = REQUIRED_SOURCE_TASK_TYPES[operation]
    let sourcePath = source.artifacts?.primaryPath ?? source.artifacts?.modelPath
    if (requiredSourceType) {
      if (source.type !== requiredSourceType) {
        throw new WorkbenchError('INVALID_SOURCE_TASK', `${operation} requires a succeeded ${requiredSourceType} task.`, { taskId: sourceTaskId, sourceType: source.type ?? null, requiredType: requiredSourceType }, EXIT.USAGE)
      }
    } else {
      if (operation === 'smartsegment') sourcePath = source.artifacts?.modelPath ?? null
      if (typeof sourcePath !== 'string' || !sourcePath) {
        throw new WorkbenchError('SOURCE_ARTIFACT_MISSING', operation === 'smartsegment'
          ? 'smartsegment(model) requires a downloaded GLB model on the source task; convert the source to GLB first.'
          : 'Source task has no downloaded model artifact to process. Download it first.', { taskId: sourceTaskId }, EXIT.USAGE)
      }
      try {
        const info = await stat(sourcePath)
        if (!info.isFile()) throw new Error('not a file')
      } catch {
        throw new WorkbenchError('SOURCE_ARTIFACT_MISSING', `Source model file is missing: ${sourcePath}`, { taskId: sourceTaskId, path: sourcePath }, EXIT.USAGE)
      }
      const sourceExt = extname(sourcePath).toLowerCase()
      if (operation === 'smartsegment' && sourceExt !== '.glb') {
        throw new WorkbenchError('INVALID_INPUT', 'smartsegment(model) accepts GLB input only; convert the source model to GLB first.', { taskId: sourceTaskId, path: sourcePath }, EXIT.USAGE)
      }
      if (!MODEL_INPUT_EXTENSIONS.has(sourceExt)) {
        throw new WorkbenchError('INVALID_INPUT', `Source artifact is not a supported model file: ${sourcePath}`, { taskId: sourceTaskId, path: sourcePath }, EXIT.USAGE)
      }
    }

    const normalizedParams = normalizeOperationParams(operation, params)
    const { account, auth } = await this.accountOrGuest({ profile })
    const quoteId = randomUUID()
    const cleanDisplay = value => typeof value === 'string'
      ? value.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)
      : ''
    const sourceQuote = source.quoteId ? this.ledger.data.quotes[source.quoteId] : null
    const sourceTitle = sourceQuote?.displayName || (sourceQuote?.name && !/^tripo-wb-[0-9a-f]{8}$/i.test(sourceQuote.name) ? sourceQuote.name : '')
    const displayName = cleanDisplay(name) || cleanDisplay(sourceTitle) || null
    const quote = {
      quoteId,
      status: QUOTE_STATUS.ESTIMATED,
      operation,
      inputKind: 'task',
      input: { kind: 'task', taskId: sourceTaskId, sourceQuoteId: source.quoteId ?? null, sourceTaskType: source.type ?? null, ...(sourcePath ? { modelPath: sourcePath } : {}) },
      sourceTaskId,
      operationParams: normalizedParams,
      requestedModel: null,
      model: null,
      wireModel: null,
      texture: null,
      pbr: null,
      name: safeName(name, `tripo-wb-${quoteId.slice(0, 8)}`),
      displayName,
      outDir: outDir ? resolve(this.cwd, outDir) : join(this.cwd, 'tripo-artifacts', quoteId),
      profile: account?.profile ?? (typeof profile === 'string' ? profile : null),
      region: account?.region ?? null,
      keyMasked: account?.keyMasked ?? null,
      apiBaseUrl: account?.apiBaseUrl ?? null,
      estimatedCredits: null,
      costKind: null,
      costSource: null,
      pricing: null,
      balanceAtQuote: account?.balance ?? null,
      currency: account?.currency ?? null,
      needsLogin: !account,
      authState: auth?.state ?? null,
      authMessage: auth?.message ?? null,
      createdAt: iso(this.now()),
      expiresAt: iso(this.now() + this.quoteTtlMs),
      warnings: [],
      advisories: [],
      planSummary: null,
      taskType: null,
      endpoint: null,
    }
    const planInput = taskInput ? sourceTaskId : sourcePath
    let dry
    if (hasOperationDryRun(operation)) {
      const planArgsList = buildOperationPlanArgsList(operation, planInput, normalizedParams, quote.name)
      for (const planArgs of planArgsList) {
        const planRun = await this.runCli(quote.profile, planArgs, { timeoutMs: 60_000 })
        if (planRun.spawnError?.code === 'ENOENT' || planRun.exitCode === 127) throw new WorkbenchError('CLI_UNAVAILABLE', 'tripo-cli was not found while preparing the quote.')
        if (planRun.exitCode !== 0 || planRun.data?.valid !== true) {
          throw new WorkbenchError('INVALID_REQUEST', 'Tripo CLI could not validate this operation.', {
            errors: planRun.data?.errors ?? [], warnings: planRun.data?.warnings ?? [], provider: structuredCliError(planRun),
          }, planRun.exitCode === 2 ? EXIT.USAGE : EXIT.ERROR)
        }
        dry ??= planRun
      }
    }
    const documentedFree = isKnownFreeOperation(operation)
    const smartSegment = operation === 'smartsegment'
    const estimate = smartSegment
      ? SMARTSEGMENT_CREDITS[normalizedParams.segType]
      : documentedFree ? 0 : numeric(dry.data.generation_credits_estimate)
    quote.estimatedCredits = estimate
    quote.costKind = estimate === null ? 'unknown' : estimate === 0 ? 'free' : 'estimated'
    quote.costSource = smartSegment || documentedFree ? 'official-docs' : 'cli-dry-run'
    quote.pricing = smartSegment
      ? `Official Tripo documentation lists smartsegment(${normalizedParams.segType}) at ${estimate} credits; the CLI command has no dry-run, so this is a documented list price, not a CLI-confirmed estimate. Actual credits settle after the task completes.`
      : documentedFree
      ? 'Tripo CLI documents rig-check as free; no API credits should be charged.'
      : estimate === null
      ? 'Tripo CLI returned no numeric estimate for this operation; actual credits are reported after the task completes.'
      : estimate === 0
        ? 'Tripo CLI reports this operation as free.'
        : 'Tripo CLI list price returned by free local dry-run; not a guarantee of acceptance or final charge.'
    if (smartSegment) {
      quote.endpoint = '/v3/mesh/smartsegment'
      quote.taskType = `smartsegment_${normalizedParams.segType}`
      quote.warnings = []
      quote.planSummary = {
        steps: [{ name: 'smartsegment', endpoint: quote.endpoint, taskType: quote.taskType }],
        deliverables: ['GLB', 'PNG mask'],
        costNotes: [`Official Tripo documentation lists smartsegment(${normalizedParams.segType}) at ${estimate} credits; the command has no dry-run.`],
        dryRun: false,
      }
      quote.advisories.push('SMARTSEGMENT_NO_DRY_RUN: Tripo CLI has no dry-run for smartsegment; the source GLB and request parameters were validated locally.')
      quote.advisories.push(`COST_FROM_OFFICIAL_DOCS: ${estimate} credits is the official documentation list price for smartsegment(${normalizedParams.segType}), not a CLI-confirmed estimate.`)
    } else {
      const steps = Array.isArray(dry.data.steps) ? dry.data.steps : []
      const lastStep = steps.at(-1)
      quote.wireModel = lastStep?.payload?.model ?? null
      quote.endpoint = lastStep?.endpoint ?? null
      quote.taskType = lastStep?.task_type ?? lastStep?.taskType ?? null
      quote.warnings = Array.isArray(dry.data.warnings) ? dry.data.warnings : []
      quote.planSummary = {
        steps: steps.map(item => ({ name: item.name, endpoint: item.endpoint, taskType: item.task_type ?? null })),
        deliverables: dry.data.deliverables ?? [],
        costNotes: dry.data.cost_notes ?? [],
      }
      if (operation === 'retarget') {
        const count = normalizedParams.animations.length
        quote.planSummary.animationCount = count
        if (count > 1) {
          quote.planSummary.costNotes = quote.planSummary.costNotes.map(note => String(note).replace(/retarget 1 animation\(s\)/i, `retarget ${count} animation(s)`))
          quote.advisories.push(`Retarget quote validated ${count} animations separately with the free local dry-run; Tripo bills per animation.`)
        }
      }
      quote.advisories.push('Operation input is validated locally by tripo make --dry-run; server-side acceptance is not guaranteed.')
    }
    if (documentedFree) quote.advisories.push('FREE_DIAGNOSTIC: Tripo CLI documents rig-check as free; task settlement should confirm 0 credits.')
    else if (!smartSegment && quote.costKind === 'unknown') quote.advisories.push('COST_NOT_ESTIMATED: Tripo CLI returned no numeric estimate; the actual credits are settled by the task.')
    if (account && estimate !== null && account.balance < estimate) quote.advisories.push(`API wallet balance ${account.balance} is lower than the ${estimate}-credit estimate. Submission will be blocked locally.`)
    this.ledger.data.quotes[quoteId] = quote
    await this.ledger.save()
    return { ok: true, quote: this.publicQuote(quote), account, auth }
  }

  buildGenerateArgs(quote, { dryRun }) {
    const args = ['make', '--model', quote.requestedModel, '-p', `texture=${quote.texture}`, '-p', `pbr=${quote.pbr === true}`, '--name', quote.name]
    if (dryRun) args.push('--dry-run')
    else args.push('--no-wait', '--yes', '--no-open')
    args.push('--')
    if (quote.input.kind === 'text') args.push(quote.input.prompt)
    else args.push(...quote.input.views.map(view => view.preparedPath))
    return args
  }

  publicQuote(quote) {
    const costKind = quote.costKind ?? (quote.estimatedCredits === 0 ? 'free' : quote.estimatedCredits == null ? 'unknown' : 'estimated')
    const sourceTask = quote.sourceTaskId ? this.ledger.data.tasks[quote.sourceTaskId] : null
    const sourcePreviewTaskId = sourceTask?.status === TASK_STATUS.SUCCEEDED && sourceTask.artifacts?.modelPath ? sourceTask.taskId : null
    return {
      quoteId: quote.quoteId, status: quote.status, operation: quote.operation, operationLabel: OPERATION_LABELS[quote.operation] ?? quote.operation, inputKind: quote.inputKind,
      input: quote.input.kind === 'text' ? { kind: 'text', prompt: quote.input.prompt } : quote.input,
      requestedModel: quote.requestedModel, model: quote.wireModel ?? quote.model, texture: quote.texture, pbr: quote.pbr === true,
      estimatedCredits: quote.estimatedCredits, actualCredits: quote.actualCredits ?? null, balanceAtQuote: quote.balanceAtQuote,
      costKind, costSource: quote.costSource ?? 'cli-dry-run', operationParams: quote.operationParams ?? null, sourceTaskId: quote.sourceTaskId ?? null, taskType: quote.taskType ?? null,
      sourcePreviewTaskId, sourcePreviewOpenedAt: quote.sourcePreviewOpenedAt ?? null,
      endpoint: quote.endpoint ?? null, planSummary: quote.planSummary ?? null,
      pricing: quote.pricing, createdAt: quote.createdAt, expiresAt: quote.expiresAt, profile: quote.profile, region: quote.region,
      needsLogin: quote.needsLogin === true, authState: quote.authState ?? null, authMessage: quote.authMessage ?? null,
      name: quote.name, displayName: quote.displayName ?? null, outDir: quote.outDir, warnings: quote.warnings, advisories: quote.advisories,
      taskId: quote.taskId ?? null, error: quote.error ?? null,
    }
  }

  publicTask(task) {
    return {
      taskId: task.taskId, quoteId: task.quoteId ?? null, type: task.type ?? null, status: task.status,
      progress: task.progress ?? null, providerStatus: task.providerStatus ?? null,
      estimatedCredits: task.estimatedCredits ?? null, actualCredits: task.actualCredits ?? null, reportedCredits: task.reportedCredits ?? null,
      createdAt: task.createdAt ?? null, updatedAt: task.updatedAt ?? null, completedAt: task.completedAt ?? null,
      modelPath: task.artifacts?.modelPath ?? null, primaryPath: task.artifacts?.primaryPath ?? task.artifacts?.modelPath ?? null,
      previewPath: task.artifacts?.previewPath ?? null, outDir: task.artifacts?.outDir ?? null,
      files: (task.artifacts?.files ?? []).map(item => ({ name: item.name, path: item.path, bytes: item.bytes, actualMime: item.actualMime ?? null })),
      formatMismatches: task.artifacts?.formatMismatches ?? [], diagnostics: task.diagnostics ?? null,
      error: task.error ?? task.lastSyncError ?? null,
    }
  }

  registerTask(quote, { taskId, type, providerStatus = 'queued', progress = null, reportedCredits = null, actualCredits = null, source = 'submit' } = {}) {
    const at = iso(this.now())
    const existing = this.ledger.data.tasks[taskId]
    const task = existing ?? {
      taskId, quoteId: quote?.quoteId ?? null, type: type ?? quote?.taskType ?? EXPECTED_TASK_TYPE[quote?.inputKind] ?? null,
      status: TASK_STATUS.QUEUED, progress: null, providerStatus: 'queued',
      estimatedCredits: quote?.estimatedCredits ?? null, actualCredits: null, reportedCredits: null,
      createdAt: at, updatedAt: at, completedAt: null,
    }
    task.quoteId ??= quote?.quoteId ?? null
    task.type ??= type ?? quote?.taskType ?? EXPECTED_TASK_TYPE[quote?.inputKind] ?? null
    task.estimatedCredits ??= quote?.estimatedCredits ?? null
    if (providerStatus) {
      task.providerStatus = providerStatus
      task.status = PROVIDER_STATUS[providerStatus] ?? TASK_STATUS.UNKNOWN
    }
    if (finiteNumber(progress)) task.progress = progress
    if (finiteNumber(reportedCredits)) task.reportedCredits = reportedCredits
    if (finiteNumber(actualCredits)) task.actualCredits = actualCredits
    task.lastSource = source
    task.updatedAt = at
    this.ledger.data.tasks[taskId] = task
    return task
  }

  classifySubmit(run, quote) {
    const at = iso(this.now())
    const provider = structuredCliError(run)
    const taskId = [run.data?.task_id, run.data?.primary?.task_id, run.data?.results?.[0]?.task_id].find(isTaskId)
    quote.lastAttempt = { finishedAt: at, exitCode: run.exitCode, timedOut: run.timedOut, provider, taskIdSeen: taskId ?? null }

    if (run.spawnError?.code === 'ENOENT' || run.exitCode === 127) {
      quote.status = QUOTE_STATUS.FAILED
      quote.error = { code: 'CLI_UNAVAILABLE', category: 'environment', message: 'tripo-cli was not found. Nothing was submitted.', charged: false }
      return { ok: false, exitCode: EXIT.ERROR, payload: { ok: false, status: quote.status, quoteId: quote.quoteId, error: quote.error } }
    }
    if (run.exitCode === 0 && taskId) {
      quote.status = QUOTE_STATUS.ACCEPTED
      quote.taskId = taskId
      quote.acceptedAt = at
      quote.error = null
      const type = run.data?.type ?? run.data?.primary?.type ?? quote.taskType ?? EXPECTED_TASK_TYPE[quote.inputKind]
      const task = this.registerTask(quote, { taskId, type, providerStatus: run.data?.status === 'queued' ? 'queued' : (run.data?.status ?? 'queued'), source: 'submit' })
      return { ok: true, exitCode: EXIT.OK, payload: { ok: true, status: 'accepted', quoteId: quote.quoteId, taskId, task: this.publicTask(task), message: 'Task accepted by Tripo. Use sync/status to follow it; credits are not final until success.' } }
    }
    if (run.timedOut || run.exitCode === EXIT.NETWORK || (run.exitCode === 0 && !taskId) || run.signal) {
      quote.status = QUOTE_STATUS.UNCERTAIN
      quote.error = {
        code: 'SUBMISSION_UNCERTAIN', category: 'ambiguous',
        message: 'Submission outcome is uncertain. Do not resubmit. Run reconcile for this quote to check the account usage for a newly created task.',
        provider, charged: 'unknown',
      }
      return { ok: false, exitCode: EXIT.NETWORK, payload: { ok: false, status: quote.status, quoteId: quote.quoteId, error: quote.error } }
    }
    const code = Number(provider.exitCode ?? run.exitCode)
    const http = numeric(provider.httpStatus)
    const deterministic = [2, 3, 4, 5, 6, 8, 9].includes(code) || (http !== null && http >= 400 && http < 500)
    if (deterministic) {
      const category = code === 5 || Number(provider.apiCode) === 2008 || /content policy/i.test(provider.message ?? '') ? 'content_policy'
        : code === 4 || Number(provider.apiCode) === 2010 ? 'insufficient_credits'
        : code === 3 ? 'authentication' : code === 2 ? 'invalid_input' : code === 9 ? 'rate_limit' : code === 8 ? 'not_found' : 'provider_rejected'
      quote.status = QUOTE_STATUS.REJECTED
      quote.error = { code: 'PROVIDER_REJECTED', category, message: provider.message, provider, charged: false }
      const exitCode = category === 'content_policy' ? EXIT.POLICY : category === 'insufficient_credits' ? EXIT.BALANCE : category === 'authentication' ? EXIT.AUTH : category === 'invalid_input' ? EXIT.USAGE : category === 'not_found' ? EXIT.NOT_FOUND : EXIT.ERROR
      return { ok: false, exitCode, payload: { ok: false, status: quote.status, quoteId: quote.quoteId, error: quote.error, note: 'Tripo explicitly rejected the request. No task was created and no credits were charged. Edit the input or top up; do not resubmit this same quote.' } }
    }
    quote.status = QUOTE_STATUS.UNCERTAIN
    quote.error = { code: 'SUBMISSION_UNCERTAIN', category: 'unexpected_adapter_or_provider_error', message: 'tripo-cli did not return a task id and the error is not a classified client rejection. Treat as uncertain; reconcile, do not resubmit.', provider, charged: 'unknown' }
    return { ok: false, exitCode: EXIT.NETWORK, payload: { ok: false, status: quote.status, quoteId: quote.quoteId, error: quote.error } }
  }

  /**
   * Validate everything that can be checked before asking the human to spend
   * credits. `submit()` runs this again after approval, so an approval that
   * arrives after expiry or an account change still cannot spend.
   */
  async validateSubmit(quoteId, { approve } = {}) {
    const quote = this.ledger.data.quotes[quoteId]
    if (!quote) throw new WorkbenchError('QUOTE_NOT_FOUND', `No quote ${quoteId} in this workbench ledger.`, {}, EXIT.NOT_FOUND)
    if (approve !== quoteId) throw new WorkbenchError('APPROVAL_REQUIRED', 'Explicit approval is required: pass --approve <quoteId> only after the user approves this exact quote.', { quoteId }, EXIT.USAGE)
    if (quote.status === QUOTE_STATUS.ESTIMATED && this.now() > Date.parse(quote.expiresAt)) {
      quote.status = QUOTE_STATUS.EXPIRED
      quote.updatedAt = iso(this.now())
      await this.ledger.save()
    }
    if (quote.status !== QUOTE_STATUS.ESTIMATED) throw new WorkbenchError('QUOTE_NOT_SUBMITTABLE', `Quote is ${quote.status}; it cannot be submitted again. Create a new quote instead.`, { quoteId, status: quote.status, error: quote.error ?? null }, quote.status === QUOTE_STATUS.EXPIRED ? EXIT.USAGE : EXIT.ERROR)

    if (quote.needsLogin) throw new WorkbenchError('LOGIN_REQUIRED', 'This guest estimate is not bound to a Tripo account. Complete login, then confirm a fresh quote; nothing was submitted or charged.', { quoteId, authState: quote.authState ?? null }, EXIT.AUTH)
    const account = await this.account({ profile: quote.profile })
    if (account.profile !== quote.profile || account.region !== quote.region || account.keyMasked !== quote.keyMasked || account.apiBaseUrl !== quote.apiBaseUrl) {
      throw new WorkbenchError('ACCOUNT_CHANGED', 'The CLI account, profile, region or key differs from the account that quoted this request.', { quoted: { profile: quote.profile, region: quote.region, keyMasked: quote.keyMasked }, current: account }, EXIT.AUTH)
    }
    const costKind = quote.costKind ?? (quote.estimatedCredits == null ? 'unknown' : 'estimated')
    if (costKind === 'unknown' && account.balance <= 0) {
      throw new WorkbenchError('INSUFFICIENT_BALANCE', 'The Tripo CLI returned no numeric estimate for this operation and the API balance is 0. Top up before submitting; nothing was charged.', { balance: account.balance, estimatedCredits: null, costKind, quoteId }, EXIT.BALANCE)
    }
    if (costKind !== 'unknown' && costKind !== 'free' && (!Number.isFinite(quote.estimatedCredits) || account.balance < quote.estimatedCredits)) {
      throw new WorkbenchError('INSUFFICIENT_BALANCE', `API balance ${account.balance} is below the estimated ${quote.estimatedCredits} credits. Top up the developer API wallet; quote was not submitted and remains unused until expiry.`, { balance: account.balance, estimatedCredits: quote.estimatedCredits, costKind, quoteId }, EXIT.BALANCE)
    }
    return { quote, account }
  }

  async submit(quoteId, { approve } = {}) {
    const { quote, account } = await this.validateSubmit(quoteId, { approve })

    const usage = await this.runCli(quote.profile, ['usage', '--limit', '50'])
    const baselineTaskIds = Array.isArray(usage.data) ? usage.data.map(item => item?.task_id).filter(Boolean) : []
    const startedAtMs = this.now()
    quote.status = QUOTE_STATUS.SUBMITTING
    quote.updatedAt = iso(startedAtMs)
    quote.attempt = { startedAt: iso(startedAtMs), baselineTaskIds, baselineAvailable: usage.exitCode === 0 && Array.isArray(usage.data) }
    await this.ledger.save()

    let run
    try {
      const submitArgs = quote.operation && quote.operation !== 'generate'
        ? buildOperationSubmitArgs(
            quote.operation,
            isTaskInputOperation(quote.operation) ? quote.sourceTaskId : quote.input?.modelPath,
            quote.operationParams ?? {},
            quote.name,
          )
        : this.buildGenerateArgs(quote, { dryRun: false })
      run = await this.runCli(quote.profile, submitArgs, { timeoutMs: this.submitTimeoutMs })
    } catch (error) {
      run = { exitCode: null, stdout: '', stderr: '', timedOut: false, spawnError: { code: error?.code, message: error?.message ?? String(error) }, data: undefined }
    }
    const outcome = this.classifySubmit(run, quote)
    quote.updatedAt = iso(this.now())
    await this.ledger.save()
    return { exitCode: outcome.exitCode, payload: { ...outcome.payload, estimatedCredits: quote.estimatedCredits, balanceBefore: account.balance } }
  }

  updateTaskFromProvider(task, raw) {
    const at = iso(this.now())
    const providerStatus = typeof raw.status === 'string' ? raw.status : 'unknown'
    task.providerStatus = providerStatus
    task.status = PROVIDER_STATUS[providerStatus] ?? TASK_STATUS.UNKNOWN
    if (finiteNumber(raw.progress)) task.progress = raw.progress
    if (typeof raw.type === 'string') task.type = raw.type
    const reported = numeric(raw.credits_consumed)
    if (reported !== null) task.reportedCredits = reported
    if (task.status === TASK_STATUS.SUCCEEDED) task.actualCredits = reported ?? task.actualCredits ?? null
    if (TERMINAL_TASK.has(task.status)) task.completedAt = raw.completed_at ?? task.completedAt ?? at
    const quote = this.ledger.data.quotes[task.quoteId]
    const rigCheck = isDiagnosticOperation(quote?.operation) || raw.type === 'animate_prerigcheck'
    const smartSegment = quote?.operation === 'smartsegment' || String(raw.type ?? '').startsWith('smartsegment_')
    if (rigCheck || smartSegment) {
      const output = raw.output && typeof raw.output === 'object' ? raw.output : {}
      const diagnostics = {}
      if (rigCheck) {
        if (typeof output.riggable === 'boolean') diagnostics.riggable = output.riggable
        if (typeof output.rig_type === 'string' && output.rig_type) diagnostics.rigType = output.rig_type
      }
      if (smartSegment) {
        if (typeof output.prompt === 'string') {
          const parts = output.prompt.split(',').map(part => part.trim()).filter(Boolean)
          if (parts.length) diagnostics.parts = parts
        }
        if (typeof output.seg_task_id === 'string' && output.seg_task_id) diagnostics.innerSegTaskId = output.seg_task_id
        if (typeof output.model_task_id === 'string' && output.model_task_id) diagnostics.innerModelTaskId = output.model_task_id
      }
      if (Object.keys(diagnostics).length) task.diagnostics = { ...(task.diagnostics ?? {}), ...diagnostics }
    }
    task.updatedAt = at
    task.lastProviderSnapshot = { status: raw.status, progress: raw.progress ?? null, credits_consumed: raw.credits_consumed ?? null, completed_at: raw.completed_at ?? null }
  }

  async sync(taskId) {
    if (taskId !== undefined && !isTaskId(taskId)) throw new WorkbenchError('INVALID_TASK_ID', 'Expected a Tripo task UUID.', {}, EXIT.USAGE)
    if (taskId !== undefined && !this.ledger.data.tasks[taskId]) {
      const quote = Object.values(this.ledger.data.quotes).find(item => item.taskId === taskId)
      this.registerTask(quote ?? null, { taskId, type: null, providerStatus: null, source: 'imported_for_sync' })
    }
    const ids = taskId !== undefined ? [taskId] : Object.keys(this.ledger.data.tasks)
    const synced = []
    const failures = []
    for (const id of ids) {
      const task = this.ledger.data.tasks[id]
      const profile = this.ledger.data.quotes[task.quoteId]?.profile
      const run = await this.runCli(profile, ['task', 'get', id])
      if (run.exitCode !== 0 || !run.data || run.data.task_id !== id || typeof run.data.status !== 'string') {
        const provider = structuredCliError(run)
        task.lastSyncError = { at: iso(this.now()), code: 'TASK_STATUS_FAILED', provider }
        failures.push({ taskId: id, error: task.lastSyncError })
        continue
      }
      task.lastSyncError = null
      this.updateTaskFromProvider(task, run.data)
      const linkedQuote = this.ledger.data.quotes[task.quoteId]
      if (linkedQuote && task.status === TASK_STATUS.SUCCEEDED) linkedQuote.actualCredits = task.actualCredits
      synced.push(this.publicTask(task))
    }
    await this.ledger.save()
    if (taskId !== undefined && failures.length > 0) return { exitCode: EXIT.NETWORK, payload: { ok: false, error: failures[0].error, taskId, tasks: synced } }
    return { exitCode: EXIT.OK, payload: { ok: failures.length === 0, synced, failures } }
  }

  async reconcile(quoteId) {
    const quote = this.ledger.data.quotes[quoteId]
    if (!quote) throw new WorkbenchError('QUOTE_NOT_FOUND', `No quote ${quoteId} in this workbench ledger.`, {}, EXIT.NOT_FOUND)
    if (quote.status === QUOTE_STATUS.ACCEPTED && quote.taskId) {
      const synced = await this.sync(quote.taskId)
      return { exitCode: synced.exitCode, payload: { ok: synced.payload.ok, recovered: false, alreadyAccepted: true, quoteId, status: 'accepted', task: this.ledger.data.tasks[quote.taskId] ? this.publicTask(this.ledger.data.tasks[quote.taskId]) : null, syncError: synced.payload.error ?? null } }
    }
    if (![QUOTE_STATUS.UNCERTAIN, QUOTE_STATUS.SUBMITTING].includes(quote.status)) {
      throw new WorkbenchError('RECONCILE_NOT_APPLICABLE', `Quote is ${quote.status}; reconcile is only for uncertain/submitting submissions.`, { quoteId, status: quote.status, error: quote.error ?? null }, EXIT.USAGE)
    }
    const usage = await this.runCli(quote.profile, ['usage', '--limit', '50'])
    if (usage.exitCode !== 0 || !Array.isArray(usage.data)) {
      throw new WorkbenchError('RECONCILE_UNAVAILABLE', 'Could not read account usage. Outcome remains uncertain; do not resubmit. Try reconcile again.', { provider: structuredCliError(usage) }, EXIT.NETWORK)
    }
    const baseline = new Set(quote.attempt?.baselineTaskIds ?? [])
    const startedMs = Date.parse(quote.attempt?.startedAt ?? quote.updatedAt)
    const expectedType = quote.taskType ?? EXPECTED_TASK_TYPE[quote.inputKind]
    const candidates = usage.data.filter(item => {
      if (!item || !isTaskId(item.task_id) || baseline.has(item.task_id)) return false
      if (item.type !== expectedType) return false
      const created = Date.parse(item.created_at)
      return !Number.isFinite(created) || !Number.isFinite(startedMs) || created >= startedMs - 5000
    })
    quote.lastReconcileAt = iso(this.now())
    if (candidates.length === 1) {
      const item = candidates[0]
      quote.status = QUOTE_STATUS.ACCEPTED
      quote.taskId = item.task_id
      quote.acceptedAt = quote.acceptedAt ?? iso(this.now())
      quote.recoveredFromUncertain = true
      quote.error = null
      const task = this.registerTask(quote, {
        taskId: item.task_id, type: item.type, providerStatus: item.status ?? 'queued', reportedCredits: numeric(item.credits_consumed),
        actualCredits: item.status === 'success' ? numeric(item.credits_consumed) : null, source: 'reconcile_usage',
      })
      await this.ledger.save()
      const synced = await this.sync(item.task_id)
      return { exitCode: EXIT.OK, payload: { ok: true, recovered: true, alreadyAccepted: false, quoteId, status: 'accepted', task: this.ledger.data.tasks[item.task_id] ? this.publicTask(this.ledger.data.tasks[item.task_id]) : this.publicTask(task), syncError: synced.payload.error ?? null, message: 'Recovered the accepted task from account usage. Do not submit the quote again.' } }
    }
    if (candidates.length === 0) {
      quote.status = QUOTE_STATUS.UNCERTAIN
      quote.reconcileAttempts = (quote.reconcileAttempts ?? 0) + 1
      await this.ledger.save()
      return { exitCode: EXIT.OK, payload: { ok: true, recovered: false, alreadyAccepted: false, quoteId, status: 'uncertain', checkedAt: iso(this.now()), message: 'No matching new task is visible in account usage yet. Do not resubmit. Wait and run reconcile again.' } }
    }
    quote.reconcileAttempts = (quote.reconcileAttempts ?? 0) + 1
    await this.ledger.save()
    throw new WorkbenchError('AMBIGUOUS_RECONCILIATION', 'More than one new task matches this uncertain submission. No task was linked automatically. Inspect candidates; do not resubmit.', { quoteId, candidates: candidates.map(item => ({ taskId: item.task_id, type: item.type, status: item.status, createdAt: item.created_at })) }, EXIT.NETWORK)
  }

  async download(taskId, { outDir } = {}) {
    if (!isTaskId(taskId)) throw new WorkbenchError('INVALID_TASK_ID', 'Expected a Tripo task UUID.', {}, EXIT.USAGE)
    if (!this.ledger.data.tasks[taskId]) {
      const quote = Object.values(this.ledger.data.quotes).find(item => item.taskId === taskId)
      this.registerTask(quote ?? null, { taskId, type: null, providerStatus: null, source: 'imported_for_download' })
    }
    const task = this.ledger.data.tasks[taskId]
    const quote = this.ledger.data.quotes[task.quoteId]
    if (isDiagnosticOperation(quote?.operation)) {
      throw new WorkbenchError('NO_ARTIFACTS', 'rig-check is a diagnostic operation and produces no downloadable model file.', { taskId, operation: quote.operation }, EXIT.USAGE)
    }
    const profile = quote?.profile
    const snapshot = await this.runCli(profile, ['task', 'get', taskId])
    if (snapshot.exitCode !== 0 || snapshot.data?.task_id !== taskId) {
      const provider = structuredCliError(snapshot)
      throw new WorkbenchError('TASK_STATUS_FAILED', 'Could not query the task before downloading.', { taskId, provider }, EXIT.NETWORK)
    }
    this.updateTaskFromProvider(task, snapshot.data)
    await this.ledger.save()
    if (task.status !== TASK_STATUS.SUCCEEDED) {
      throw new WorkbenchError('TASK_NOT_READY', `Task is ${task.status}; only successful tasks can be downloaded.`, { taskId, status: task.status, progress: task.progress ?? null }, EXIT.TASK)
    }
    const destination = resolve(this.cwd, outDir ?? quote?.outDir ?? join(this.cwd, 'tripo-artifacts', taskId))
    await mkdir(destination, { recursive: true })
    const run = await this.runCli(profile, ['task', 'get', taskId, '--download', '--out', destination, '--json', '--yes', '--no-open'], { timeoutMs: this.downloadTimeoutMs })
    if (run.exitCode !== 0 || run.data?.status !== 'success' || !Array.isArray(run.data.files)) {
      const provider = structuredCliError(run)
      task.lastDownloadError = { at: iso(this.now()), provider }
      await this.ledger.save()
      throw new WorkbenchError('DOWNLOAD_FAILED', 'Task succeeded, but tripo-cli could not download its artifacts. Do not regenerate; retry download for this task id.', { taskId, provider }, run.exitCode === EXIT.NOT_FOUND ? EXIT.NOT_FOUND : EXIT.NETWORK)
    }
    task.lastDownloadError = null
    const files = []
    const mismatches = []
    for (const reportedName of run.data.files) {
      if (typeof reportedName !== 'string' || !reportedName) continue
      // Real tripo-cli returns absolute paths when --out is absolute; older/mock responses use relative names.
      const name = basename(reportedName)
      const path = ensureInside(destination, isAbsolute(reportedName) ? resolve(reportedName) : resolve(destination, reportedName))
      let info
      try { info = await stat(path) } catch { throw new WorkbenchError('ARTIFACT_MISSING', `tripo-cli reported ${reportedName} but it is absent after download.`, { taskId, file: reportedName, destination }, EXIT.ERROR) }
      if (!info.isFile()) throw new WorkbenchError('ARTIFACT_INVALID', `Downloaded artifact is not a regular file: ${reportedName}`, { taskId }, EXIT.ERROR)
      const declaredExt = extname(name).toLowerCase()
      const declaredMime = MIME_BY_EXT[declaredExt] ?? null
      const actualMime = await sniffMime(path)
      let correctedName = null
      let correctedPath = null
      if (declaredMime && actualMime && actualMime !== declaredMime) {
        const actualExt = EXT_BY_MIME[actualMime]
        if (actualExt) {
          correctedName = `${basename(name, extname(name))}${actualExt}`
          if (correctedName !== name) {
            correctedPath = join(dirname(path), correctedName)
            await copyFile(path, correctedPath)
          }
        }
        mismatches.push({ file: name, declaredMime, actualMime, correctedFile: correctedName, correctedPath, action: correctedPath ? 'kept original bytes and copied them under the actual extension' : 'none' })
      }
      files.push({ name, path, bytes: info.size, declaredMime, actualMime, correctedFile: correctedName, correctedPath })
    }
    const isGeneration = !quote?.operation || quote.operation === 'generate'
    const glb = files.find(item => item.name.toLowerCase().endsWith('.glb'))
    const validGlb = glb?.actualMime === 'model/gltf-binary' ? glb : null
    let primary
    if (isGeneration) {
      if (!glb) throw new WorkbenchError('ARTIFACT_INVALID', 'Downloaded artifacts contain no GLB model.', { taskId, destination, files: files.map(item => item.name) }, EXIT.ERROR)
      if (!validGlb) throw new WorkbenchError('ARTIFACT_INVALID', 'Downloaded .glb does not start with the glTF binary magic bytes.', { taskId, model: glb.path, actualMime: glb.actualMime }, EXIT.ERROR)
      primary = glb
    } else {
      const expectedExt = quote.operation === 'convert' && quote.operationParams?.format
        ? `.${String(quote.operationParams.format).toLowerCase()}`
        : null
      primary = (expectedExt ? files.find(item => extname(item.name).toLowerCase() === expectedExt) : null)
        ?? validGlb
        ?? files.find(item => MODEL_OUTPUT_EXTENSIONS.has(extname(item.name).toLowerCase()))
      if (!primary) throw new WorkbenchError('ARTIFACT_INVALID', 'Downloaded artifacts contain no supported model output (GLB, GLTF, FBX, OBJ, STL, USDZ or 3MF).', { taskId, destination, files: files.map(item => item.name) }, EXIT.ERROR)
      if (expectedExt === '.glb' && primary === glb && !validGlb) {
        throw new WorkbenchError('ARTIFACT_INVALID', 'Downloaded .glb does not start with the glTF binary magic bytes.', { taskId, model: glb.path, actualMime: glb.actualMime }, EXIT.ERROR)
      }
    }
    const preview = files.find(item => item.name === 'generated_image.jpeg' && item.actualMime === 'image/jpeg')
      ?? files.find(item => item.name === 'rendered_image.webp' && item.actualMime === 'image/webp')
      ?? files.find(item => item.actualMime === 'image/png' || item.actualMime === 'image/jpeg' || item.actualMime === 'image/webp')
    task.artifacts = {
      outDir: destination,
      modelPath: validGlb?.path ?? null,
      modelBytes: validGlb?.bytes ?? null,
      primaryPath: primary.path,
      primaryName: primary.name,
      primaryBytes: primary.bytes,
      previewPath: preview?.correctedPath ?? preview?.path ?? null,
      files,
      formatMismatches: mismatches,
      downloadedAt: iso(this.now()),
    }
    task.updatedAt = iso(this.now())
    await this.ledger.save()
    return {
      ok: true, taskId, status: task.status, actualCredits: task.actualCredits ?? numeric(run.data.credits_consumed), estimatedCredits: task.estimatedCredits ?? null,
      modelPath: task.artifacts.modelPath, primaryPath: task.artifacts.primaryPath, previewPath: task.artifacts.previewPath, outDir: destination, files, formatMismatches: mismatches,
      note: mismatches.length ? 'Provider preview extension/MIME mismatch was detected and a byte-identical alias with the real extension was created; the raw file was kept.' : undefined,
    }
  }

  inspect(id) {
    if (this.ledger.data.quotes[id]) {
      const quote = this.ledger.data.quotes[id]
      return { ok: true, kind: 'quote', quote: this.publicQuote(quote), task: quote.taskId && this.ledger.data.tasks[quote.taskId] ? this.publicTask(this.ledger.data.tasks[quote.taskId]) : null, attempt: quote.attempt ? { startedAt: quote.attempt.startedAt, baselineAvailable: quote.attempt.baselineAvailable } : null }
    }
    if (this.ledger.data.tasks[id]) return { ok: true, kind: 'task', task: this.publicTask(this.ledger.data.tasks[id]) }
    throw new WorkbenchError('NOT_FOUND', `No quote or task ${id} in this workbench ledger.`, {}, EXIT.NOT_FOUND)
  }

  listTasks() {
    return { ok: true, tasks: Object.values(this.ledger.data.tasks).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).map(task => this.publicTask(task)) }
  }
}
