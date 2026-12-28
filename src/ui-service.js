/*
 * @gongch/Tripo3D Creator — original project: https://github.com/gongchunhui2018/dsh-tripo3d-creator
 * Copyright (C) 2026 Gongch
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import { EventEmitter } from 'node:events'
import { EXIT, QUOTE_STATUS, TASK_STATUS } from './constants.js'
import { WorkbenchError } from './errors.js'
import { Workbench } from './workbench.js'
import { structuredCliError } from './tripo-runner.js'
import { isDiagnosticOperation } from './operations.js'

const ACTIVE_TASKS = new Set([TASK_STATUS.QUEUED, TASK_STATUS.RUNNING, TASK_STATUS.UNKNOWN])

/**
 * Host-side service shared by DSH tools and the UI HTTP bridge.
 * The CLI wrapper remains the source of truth; this class adds serialization, background sync,
 * auto-download, uncertain-submission reconciliation and one-time viewer presentation claims.
 */
export class WorkbenchService extends EventEmitter {
  constructor({ ledger, stateDir, runner, cwd = process.cwd(), env = process.env, now = () => Date.now(), pollMs = 1500, autoPoll = true, ...rest } = {}) {
    super()
    if (!ledger || !stateDir || !runner) throw new Error('WorkbenchService needs ledger, stateDir and runner')
    this.ledger = ledger
    this.stateDir = stateDir
    this.runner = runner
    this.cwd = cwd
    this.env = env
    this.now = now
    this.pollMs = pollMs
    this.autoPoll = autoPoll
    this.options = rest
    this.queue = Promise.resolve()
    this.timer = null
    this.ticking = false
    this.uncertainBackoff = new Map()
    this.downloadBackoff = new Map()
  }

  workbench(cwd = this.cwd) {
    return new Workbench({ runner: this.runner, ledger: this.ledger, stateDir: this.stateDir, cwd: cwd || this.cwd, env: this.env, now: this.now, ...this.options })
  }

  enqueue(task) {
    const run = this.queue.then(task, task)
    this.queue = run.catch(() => {})
    return run
  }

  quote(args, { cwd, sessionId } = {}) {
    return this.enqueue(async () => {
      const result = await this.workbench(cwd).quote(args)
      if (sessionId) {
        const saved = this.ledger.data.quotes[result.quote.quoteId]
        if (saved) { saved.sessionId = String(sessionId); await this.ledger.save() }
      }
      this.emit('change')
      return result
    })
  }

  /**
   * Re-estimate an editable quote after the user changes model, texture or
   * PBR. The CLI dry-run is free. A new quote becomes the Session's latest and
   * the old one is invalidated so a stale id can never spend under the new UI
   * selection.
   */
  async reprice(quoteId, changes = {}) {
    return this.enqueue(async () => {
      const old = this.ledger.data.quotes[quoteId]
      if (!old) throw new WorkbenchError('QUOTE_NOT_FOUND', `No quote ${quoteId} in this workbench ledger.`, {}, EXIT.NOT_FOUND)
      const editable = [QUOTE_STATUS.ESTIMATED, QUOTE_STATUS.EXPIRED, QUOTE_STATUS.REJECTED, QUOTE_STATUS.FAILED]
      if (!editable.includes(old.status) || old.taskId) {
        throw new WorkbenchError('QUOTE_NOT_EDITABLE', `Quote is ${old.status}; settings can only be changed before submission or after a terminal quote.`, { quoteId, status: old.status }, EXIT.USAGE)
      }
      if (changes.model !== undefined && (typeof changes.model !== 'string' || !changes.model.trim())) throw new WorkbenchError('INVALID_INPUT', 'model must be a non-empty model id.', {}, EXIT.USAGE)
      if (changes.texture !== undefined && typeof changes.texture !== 'boolean') throw new WorkbenchError('INVALID_INPUT', 'texture must be a boolean.', {}, EXIT.USAGE)
      if (changes.pbr !== undefined && typeof changes.pbr !== 'boolean') throw new WorkbenchError('INVALID_INPUT', 'pbr must be a boolean.', {}, EXIT.USAGE)
      const args = old.operation && old.operation !== 'generate'
        ? {
            operation: old.operation,
            sourceTaskId: old.sourceTaskId ?? old.input?.taskId,
            params: old.operationParams ?? {},
            profile: old.profile,
            name: old.displayName || (/^tripo-wb-[0-9a-f]{8}$/i.test(old.name) ? undefined : old.name),
          }
        : {
            model: changes.model ?? old.requestedModel,
            texture: changes.texture ?? old.texture,
            pbr: changes.pbr ?? (old.pbr === true),
            profile: old.profile,
            name: old.displayName || (/^tripo-wb-[0-9a-f]{8}$/i.test(old.name) ? undefined : old.name),
          }
      if (old.operation && old.operation !== 'generate') {
        // Processing operations keep their own source/params; generation-only
        // edits (model/texture/PBR) are intentionally ignored.
      } else if (old.input.kind === 'text') args.prompt = old.input.prompt
      else for (const view of old.input.views ?? []) args[view.role] = view.preparedPath
      const wb = this.workbench(old.cwd ?? this.cwd)
      const result = await wb.quote(args)
      const created = this.ledger.data.quotes[result.quote.quoteId]
      if (created) created.sessionId = old.sessionId ?? null
      old.status = QUOTE_STATUS.EXPIRED
      old.supersededBy = result.quote.quoteId
      old.supersededAt = new Date(this.now()).toISOString()
      old.updatedAt = old.supersededAt
      await this.ledger.save()
      this.emit('change')
      return result
    })
  }

  /**
   * Check that a quote is still spendable before showing the native approval
   * panel. This never submits; submit() validates again after the user's
   * one-shot approval.
   */
  async preflightSubmit(quoteId) {
    return this.enqueue(async () => {
      const quote = this.ledger.data.quotes[quoteId]
      const wb = this.workbench(quote?.cwd ?? this.cwd)
      try {
        const checked = await wb.validateSubmit(quoteId, { approve: quoteId })
        return { quote: wb.publicQuote(checked.quote), balance: checked.account.balance }
      } finally {
        this.emit('change')
      }
    })
  }

  async submit(quoteId) {
    const result = await this.enqueue(async () => {
      const quote = this.ledger.data.quotes[quoteId]
      if (!quote) return this.workbench().submit(quoteId, { approve: quoteId })
      const outcome = await this.workbench(quote.cwd ?? this.cwd).submit(quoteId, { approve: quoteId })
      this.emit('change')
      return outcome
    })
    if (this.autoPoll) { this.ensureWorker(); await this.tick().catch(() => {}) }
    return result
  }

  async reconcile(quoteId) {
    const result = await this.enqueue(async () => {
      const outcome = await this.workbench().reconcile(quoteId)
      this.emit('change')
      return outcome
    })
    if (this.autoPoll) { this.ensureWorker(); await this.tick().catch(() => {}) }
    return result
  }

  async sync(taskId) {
    return this.enqueue(async () => {
      const outcome = await this.workbench().sync(taskId)
      this.emit('change')
      return outcome
    })
  }

  async download(taskId, options = {}) {
    return this.enqueue(async () => {
      try {
        const result = await this.workbench().download(taskId, options)
        this.emit('change')
        return result
      } catch (error) {
        this.emit('change')
        throw error
      }
    })
  }

  async refreshAccount(options = {}) {
    return this.enqueue(() => this.workbench().account(options))
  }

  /**
   * Start Tripo CLI's official device login. The key is written by tripo-cli
   * into its own profile storage; this service only relays the verification
   * URL and one-time code.
   */
  async startLogin(quoteId, region) {
    if (!['cn', 'ov'].includes(region)) throw new WorkbenchError('INVALID_REGION', 'region must be cn or ov.', {}, EXIT.USAGE)
    return this.enqueue(async () => {
      const quote = quoteId ? this.ledger.data.quotes[quoteId] : null
      const profile = quote?.profile ?? undefined
      const wb = this.workbench(quote?.cwd ?? this.cwd)
      const { account: existing } = await wb.accountOrGuest({ profile })
      if (existing) return { ok: true, status: 'already-authenticated', account: existing }
      const result = await wb.runCli(profile, ['login', '--region', region, '--no-wait', '--no-open', '--yes'], { timeoutMs: 30_000 })
      if (result.spawnError?.code === 'ENOENT' || result.exitCode === 127) throw new WorkbenchError('CLI_UNAVAILABLE', 'tripo-cli was not found. Install it or set TRIPO_WB_TRIO_BIN.')
      const data = result.data
      if (result.exitCode !== 0 || !data) {
        throw new WorkbenchError('LOGIN_START_FAILED', 'Could not start Tripo login. Check the network and try again.', { provider: structuredCliError(result) }, EXIT.AUTH)
      }
      if (data.status === 'logged_in') return { ok: true, status: 'logged_in', account: await wb.account({ profile }) }
      if (data.status !== 'pending' || typeof data.verification_url !== 'string' || typeof data.user_code !== 'string') {
        throw new WorkbenchError('LOGIN_START_FAILED', 'Tripo CLI returned no authorization URL.', { provider: structuredCliError(result) }, EXIT.AUTH)
      }
      return {
        ok: true, status: 'pending', region: data.region ?? region, profile: data.profile ?? null,
        userCode: data.user_code, verificationUrl: data.verification_url, expiresIn: data.expires_in ?? null,
      }
    })
  }

  /**
   * Check the pending device grant once. Re-running the same command is the
   * official way to finish a no-wait login after the human approves.
   */
  async completeLogin(quoteId, region) {
    if (!['cn', 'ov'].includes(region)) throw new WorkbenchError('INVALID_REGION', 'region must be cn or ov.', {}, EXIT.USAGE)
    return this.enqueue(async () => {
      const quote = quoteId ? this.ledger.data.quotes[quoteId] : null
      const profile = quote?.profile ?? undefined
      const wb = this.workbench(quote?.cwd ?? this.cwd)
      const { account: existing } = await wb.accountOrGuest({ profile })
      if (existing) return { ok: true, status: 'logged_in', account: existing }
      const result = await wb.runCli(profile, ['login', '--region', region, '--no-wait', '--no-open', '--yes'], { timeoutMs: 30_000 })
      if (result.spawnError?.code === 'ENOENT' || result.exitCode === 127) throw new WorkbenchError('CLI_UNAVAILABLE', 'tripo-cli was not found. Install it or set TRIPO_WB_TRIO_BIN.')
      const data = result.data
      if (result.exitCode !== 0 || !data) {
        throw new WorkbenchError('LOGIN_NOT_COMPLETED', 'Tripo login could not be completed. Restart the login flow if the code expired.', { provider: structuredCliError(result) }, EXIT.AUTH)
      }
      if (data.status === 'pending') {
        return { ok: true, status: 'pending', region: data.region ?? region, userCode: data.user_code ?? null, verificationUrl: data.verification_url ?? null, expiresIn: data.expires_in ?? null }
      }
      if (data.status !== 'logged_in') {
        throw new WorkbenchError('LOGIN_NOT_COMPLETED', 'Tripo CLI returned an unexpected login result.', { provider: structuredCliError(result) }, EXIT.AUTH)
      }
      const account = await wb.account({ profile })
      this.emit('change')
      return { ok: true, status: 'logged_in', account }
    })
  }

  snapshot({ quoteId, taskId } = {}) {
    const wb = this.workbench()
    let quote = quoteId ? this.ledger.data.quotes[quoteId] : undefined
    if (!quote && taskId) quote = Object.values(this.ledger.data.quotes).find(item => item.taskId === taskId)
    const resolvedTaskId = taskId ?? quote?.taskId
    const task = resolvedTaskId ? this.ledger.data.tasks[resolvedTaskId] : undefined
    return {
      ok: Boolean(quote || task),
      quote: quote ? wb.publicQuote(quote) : null,
      task: task ? wb.publicTask(task) : null,
      taskArtifacts: task?.artifacts ?? null,
      presented: Boolean(task?.autoOpenedAt),
      quoteExpired: quote?.status === QUOTE_STATUS.ESTIMATED ? this.now() > Date.parse(quote.expiresAt) : false,
      now: this.now(),
    }
  }

  /** Newest quote by createdAt for a Session, regardless of HTML dock visibility. */
  latestQuoteForSession(sessionId, { includeDismissed = false } = {}) {
    const latest = Object.values(this.ledger.data.quotes)
      .filter(quote => quote.sessionId === sessionId)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0]
    if (!latest || (!includeDismissed && latest.dockDismissedAt)) return null
    return latest
  }

  /**
   * Snapshot for the current Session's composer dock. Only the newest quote
   * created from that Session is eligible, so dismissing it never resurrects
   * an older quote. Quotes created by the offline CLI have no sessionId.
   */
  dock(sessionId) {
    const latest = this.latestQuoteForSession(sessionId)
    if (!latest) {
      return { ok: true, quote: null, task: null, taskArtifacts: null, presented: false, quoteExpired: false, now: this.now(), sessionId }
    }
    return { ...this.snapshot({ quoteId: latest.quoteId }), sessionId }
  }

  async dismissDock(quoteId) {
    return this.enqueue(async () => {
      const quote = this.ledger.data.quotes[quoteId]
      if (!quote) throw new WorkbenchError('QUOTE_NOT_FOUND', `No quote ${quoteId} in this workbench ledger.`, {}, EXIT.NOT_FOUND)
      quote.dockDismissedAt = new Date(this.now()).toISOString()
      await this.ledger.save()
      this.emit('change')
      return { ok: true, quoteId, dockDismissedAt: quote.dockDismissedAt }
    })
  }

  async claimOpen(taskId) {
    return this.enqueue(async () => {
      const task = this.ledger.data.tasks[taskId]
      if (!task || task.status !== TASK_STATUS.SUCCEEDED || !task.artifacts?.modelPath) return { ok: true, shouldOpen: false, reason: 'not-ready' }
      if (task.autoOpenedAt) return { ok: true, shouldOpen: false, reason: 'already-opened', openedAt: task.autoOpenedAt }
      task.autoOpenedAt = new Date(this.now()).toISOString()
      await this.ledger.save()
      this.emit('change')
      return { ok: true, shouldOpen: true, openedAt: task.autoOpenedAt }
    })
  }

  /**
   * One-time "before editing" preview for an operation quote. This is a pure
   * presentation claim: it never submits the quote, changes its cost, or
   * downloads anything. Only a succeeded source task with a validated GLB is
   * eligible.
   */
  async claimSourcePreview(quoteId) {
    return this.enqueue(async () => {
      const quote = this.ledger.data.quotes[quoteId]
      if (!quote) throw new WorkbenchError('QUOTE_NOT_FOUND', `No quote ${quoteId} in this workbench ledger.`, {}, EXIT.NOT_FOUND)
      if (quote.status !== QUOTE_STATUS.ESTIMATED || quote.taskId) {
        return { ok: true, shouldOpen: false, reason: 'not-a-pending-quote' }
      }
      const source = quote.sourceTaskId ? this.ledger.data.tasks[quote.sourceTaskId] : null
      if (!source || source.status !== TASK_STATUS.SUCCEEDED || !source.artifacts?.modelPath) {
        return { ok: true, shouldOpen: false, reason: 'no-source-glb' }
      }
      if (quote.sourcePreviewOpenedAt) {
        return { ok: true, shouldOpen: false, reason: 'already-opened', openedAt: quote.sourcePreviewOpenedAt, taskId: source.taskId }
      }
      quote.sourcePreviewOpenedAt = new Date(this.now()).toISOString()
      await this.ledger.save()
      this.emit('change')
      return { ok: true, shouldOpen: true, taskId: source.taskId, openedAt: quote.sourcePreviewOpenedAt, preview: true }
    })
  }

  needsDownload(task) {
    if (!task || task.status !== TASK_STATUS.SUCCEEDED || task.artifacts?.downloadedAt) return false
    const quote = this.ledger.data.quotes[task.quoteId]
    return !isDiagnosticOperation(quote?.operation)
  }

  async pollOnce() {
    const wb = this.workbench()
    const quotes = Object.values(this.ledger.data.quotes)
    for (const quote of quotes) {
      if (quote.status !== QUOTE_STATUS.UNCERTAIN) continue
      const state = this.uncertainBackoff.get(quote.quoteId) ?? { nextAt: 0, delay: this.pollMs }
      if (this.now() < state.nextAt) continue
      try {
        const outcome = await wb.reconcile(quote.quoteId)
        if (outcome.payload?.recovered || outcome.payload?.alreadyAccepted) this.uncertainBackoff.delete(quote.quoteId)
        else { state.delay = Math.min(Math.round(state.delay * 1.6), 15_000); state.nextAt = this.now() + state.delay; this.uncertainBackoff.set(quote.quoteId, state) }
      } catch { state.delay = Math.min(Math.round(state.delay * 1.6), 15_000); state.nextAt = this.now() + state.delay; this.uncertainBackoff.set(quote.quoteId, state) }
    }
    const tasks = Object.values(this.ledger.data.tasks)
    for (const task of tasks) {
      if (ACTIVE_TASKS.has(task.status)) {
        await wb.sync(task.taskId).catch(() => {})
      }
      const fresh = this.ledger.data.tasks[task.taskId]
      if (this.needsDownload(fresh)) {
        const state = this.downloadBackoff.get(task.taskId) ?? { nextAt: 0, delay: this.pollMs }
        if (this.now() < state.nextAt) continue
        try {
          await wb.download(task.taskId, { outDir: this.ledger.data.quotes[fresh.quoteId]?.outDir })
          this.downloadBackoff.delete(task.taskId)
        } catch {
          state.delay = Math.min(Math.round(state.delay * 1.7), 15_000)
          state.nextAt = this.now() + state.delay
          this.downloadBackoff.set(task.taskId, state)
        }
      }
    }
    this.emit('change')
  }

  activeWork() {
    return Object.values(this.ledger.data.quotes).some(q => q.status === QUOTE_STATUS.UNCERTAIN || q.status === QUOTE_STATUS.SUBMITTING)
      || Object.values(this.ledger.data.tasks).some(t => ACTIVE_TASKS.has(t.status) || this.needsDownload(t))
  }

  ensureWorker() {
    if (!this.autoPoll || this.timer) return
    this.timer = setInterval(() => { void this.tick().catch(() => {}) }, this.pollMs)
    this.timer.unref?.()
  }

  stop() {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  tick() {
    if (this.ticking) return Promise.resolve()
    this.ticking = true
    return this.enqueue(() => this.pollOnce()).finally(() => { this.ticking = false })
  }

  start() {
    this.ensureWorker()
    return this.tick().catch(() => {})
  }
}
