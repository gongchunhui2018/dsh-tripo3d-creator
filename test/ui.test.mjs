/*
 * @gongch/Tripo3D Creator — original project: https://github.com/gongchunhui2018/dsh-tripo3d-creator
 * Copyright (C) 2026 Gongch
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Ledger } from '../src/ledger.js'
import { TripoRunner } from '../src/tripo-runner.js'
import { WorkbenchService } from '../src/ui-service.js'

const pkg = dirname(dirname(fileURLToPath(import.meta.url)))
const mock = join(pkg, 'test', 'fixtures', 'mock-tripo.js')
const TASK = '11111111-1111-4111-8111-111111111111'
const RIG_CHECK_TASK = '33333333-3333-4333-8333-333333333333'
const SMARTSEGMENT_TASK = '88888888-8888-4888-8888-888888888888'

async function serviceSandbox(extra = {}) {
  const root = mkdtempSync(join(tmpdir(), 'tripo-wb-ui-'))
  const mockDir = join(root, 'mock'); const stateDir = join(root, 'state'); const usageFile = join(mockDir, 'usage.json')
  mkdirSync(mockDir, { recursive: true }); writeFileSync(usageFile, '[]')
  const env = { ...process.env, TRIPO_WB_TRIO_BIN: mock, MOCK_DIR: mockDir, MOCK_USAGE_FILE: usageFile, ...extra }
  const runner = new TripoRunner({ binary: mock, env, cwd: root, timeoutMs: 15000 })
  const ledger = await Ledger.open(stateDir)
  const service = new WorkbenchService({ ledger, stateDir, runner, cwd: root, env, autoPoll: false, quoteTtlMs: 600000 })
  const usage = () => JSON.parse(readFileSync(usageFile, 'utf8'))
  const setUsage = value => writeFileSync(usageFile, JSON.stringify(value))
  return { root, mockDir, stateDir, env, ledger, service, usage, setUsage }
}

test('UI service: quote stays free, submit accepted, background tick syncs -> auto-downloads -> claim-open once', async () => {
  const s = await serviceSandbox()
  try {
    const q = await s.service.quote({ prompt: 'original robot', model: 'tripo-v3.1' }, { cwd: s.root })
    assert.equal(q.ok, true); assert.equal(q.quote.estimatedCredits, 30)
    assert.equal(s.usage().length, 0)
    let snap = s.service.snapshot({ quoteId: q.quote.quoteId })
    assert.equal(snap.quote.status, 'estimated'); assert.equal(snap.task, null); assert.equal(snap.presented, false)
    const submitted = await s.service.submit(q.quote.quoteId)
    assert.equal(submitted.exitCode, 0); assert.equal(submitted.payload.status, 'accepted'); assert.equal(submitted.payload.taskId, TASK)
    assert.equal(s.ledger.data.tasks[TASK].status, 'queued')
    // Mock provider completes on the next poll.
    const items = s.usage(); items[0].status = 'success'; items[0].progress = 100; items[0].credits_consumed = 20; s.setUsage(items)
    await s.service.tick()
    const task = s.ledger.data.tasks[TASK]
    assert.equal(task.status, 'succeeded'); assert.equal(task.progress, 100); assert.equal(task.actualCredits, 20); assert.ok(task.artifacts?.modelPath)
    assert.ok(task.artifacts.modelPath.startsWith(s.root)); assert.equal(existsSync(task.artifacts.modelPath), true); assert.equal(statSync(task.artifacts.previewPath).isFile(), true)
    assert.equal(task.artifacts.formatMismatches.length, 1); assert.equal(task.artifacts.formatMismatches[0].actualMime, 'image/webp')
    assert.equal(s.ledger.data.quotes[q.quote.quoteId].actualCredits, 20)
    snap = s.service.snapshot({ quoteId: q.quote.quoteId })
    assert.equal(snap.task.modelPath, task.artifacts.modelPath); assert.equal(snap.presented, false); assert.equal(snap.quoteExpired, false)
    const claim = await s.service.claimOpen(TASK)
    assert.equal(claim.shouldOpen, true)
    assert.equal(s.ledger.data.tasks[TASK].autoOpenedAt, claim.openedAt)
    const second = await s.service.claimOpen(TASK)
    assert.equal(second.shouldOpen, false); assert.equal(second.reason, 'already-opened')
    assert.equal(s.service.snapshot({ taskId: TASK }).presented, true)
    // A second tick is idempotent and does not re-download or mutate the artifact.
    await s.service.tick(); assert.equal(s.ledger.data.tasks[TASK].artifacts.downloadedAt, task.artifacts?.downloadedAt)
  } finally { s.service.stop() }
})

test('UI service: uncertain submission is recovered by service.reconcile, never resubmits', async () => {
  const s = await serviceSandbox({ MOCK_SUBMIT: 'network_uncertain', MOCK_ACCEPT_ON_NETWORK: '1' })
  try {
    const q = await s.service.quote({ prompt: 'original robot' }, { cwd: s.root })
    const outcome = await s.service.submit(q.quote.quoteId)
    assert.equal(outcome.exitCode, 7); assert.equal(s.service.snapshot({ quoteId: q.quote.quoteId }).quote.status, 'uncertain')
    const rec = await s.service.reconcile(q.quote.quoteId)
    assert.equal(rec.exitCode, 0); assert.equal(rec.payload.recovered, true); assert.equal(rec.payload.task.taskId, TASK)
    assert.equal(s.ledger.data.quotes[q.quote.quoteId].status, 'accepted'); assert.equal(s.ledger.data.tasks[TASK].status, 'running')
  } finally { s.service.stop() }
})

test('UI service: policy rejection is terminal and snapshot carries provider details for the red card', async () => {
  const s = await serviceSandbox({ MOCK_SUBMIT: 'reject_policy' })
  try {
    const q = await s.service.quote({ prompt: 'blocked' }, { cwd: s.root })
    const outcome = await s.service.submit(q.quote.quoteId)
    assert.equal(outcome.exitCode, 5); assert.equal(outcome.payload.status, 'rejected')
    const snap = s.service.snapshot({ quoteId: q.quote.quoteId })
    assert.equal(snap.quote.status, 'rejected'); assert.equal(snap.quote.error.category, 'content_policy'); assert.equal(snap.quote.error.provider.requestId, 'mock-request-policy-2008'); assert.equal(snap.task, null)
    // A rejected quote cannot be claimed/opened and no background retry exists.
    assert.equal((await s.service.claimOpen(TASK)).shouldOpen, false)
  } finally { s.service.stop() }
})

test('UI service: background polling is backoff-safe and resolves an accepted success without any client status call', async () => {
  const s = await serviceSandbox({ MOCK_ESTIMATE: '20' })
  try {
    let now = 1_000_000
    s.service.now = () => now
    const q = await s.service.quote({ prompt: 'original robot', outDir: join(s.root, 'artifacts') }, { cwd: s.root })
    const outcome = await s.service.submit(q.quote.quoteId)
    assert.equal(outcome.exitCode, 0)
    const items = s.usage(); items[0].status = 'success'; items[0].progress = 100; items[0].credits_consumed = 20; s.setUsage(items)
    await s.service.pollOnce()
    const task = s.ledger.data.tasks[TASK]
    assert.equal(task.status, 'succeeded'); assert.equal(task.artifacts.modelPath, join(s.root, 'artifacts', 'model.glb')); assert.equal(task.actualCredits, 20)
  } finally { s.service.stop() }
})

test('UI service: guest quote, device login, then automatic account-bound reprice', async () => {
  const s = await serviceSandbox({ MOCK_AUTH: '0' })
  try {
    const q = await s.service.quote({ prompt: 'guest robot', model: 'tripo-v3.1' }, { cwd: s.root, sessionId: 'session-guest' })
    assert.equal(q.quote.needsLogin, true); assert.equal(q.quote.region, null); assert.equal(q.quote.balanceAtQuote, null)
    assert.equal(s.service.dock('session-guest').quote.quoteId, q.quote.quoteId)
    await assert.rejects(() => s.service.preflightSubmit(q.quote.quoteId), error => error.code === 'LOGIN_REQUIRED')

    const start = await s.service.startLogin(q.quote.quoteId, 'cn')
    assert.equal(start.status, 'pending'); assert.equal(start.userCode, 'MOCK-CN'); assert.match(start.verificationUrl, /cli-auth/)
    assert.equal((await s.service.completeLogin(q.quote.quoteId, 'cn')).status, 'pending')
    writeFileSync(join(s.mockDir, 'login-approved'), '1')
    const done = await s.service.completeLogin(q.quote.quoteId, 'cn')
    assert.equal(done.status, 'logged_in'); assert.equal(done.account.balance, 600); assert.equal(done.account.region, 'cn')

    const repriced = await s.service.reprice(q.quote.quoteId, {})
    assert.equal(repriced.quote.needsLogin, false); assert.equal(repriced.quote.profile, 'default'); assert.equal(repriced.quote.region, 'cn'); assert.equal(repriced.quote.estimatedCredits, 30)
    assert.equal(s.ledger.data.quotes[q.quote.quoteId].status, 'expired')
    assert.equal(s.service.dock('session-guest').quote.quoteId, repriced.quote.quoteId)
  } finally { s.service.stop() }
})

test('UI service: operation reprice keeps the operation and polling downloads non-GLB output without opening the GLB viewer', async () => {
  const s = await serviceSandbox()
  try {
    const generation = await s.service.quote({ prompt: 'source robot', model: 'tripo-v3.1' }, { cwd: s.root })
    await s.service.submit(generation.quote.quoteId)
    const items = s.usage(); items[0].status = 'success'; items[0].progress = 100; items[0].credits_consumed = 20; s.setUsage(items)
    await s.service.tick()
    assert.ok(s.ledger.data.tasks[TASK].artifacts?.modelPath)

    const operation = await s.service.quote({
      operation: 'convert', sourceTaskId: TASK, params: { format: 'fbx', fbxPreset: 'blender' }, name: 'robot fbx',
    }, { cwd: s.root, sessionId: 'session-operation' })
    assert.equal(operation.quote.operation, 'convert'); assert.equal(operation.quote.costKind, 'unknown')
    assert.equal(operation.quote.sourceTaskId, TASK); assert.equal(operation.quote.taskType, 'convert_model')
    assert.equal(s.service.dock('session-operation').quote.quoteId, operation.quote.quoteId)

    // Generation-only UI edits cannot silently change a processing operation.
    const repriced = await s.service.reprice(operation.quote.quoteId, { model: 'tripo-v3.5', texture: false, pbr: true })
    assert.equal(repriced.quote.operation, 'convert'); assert.equal(repriced.quote.sourceTaskId, TASK)
    assert.equal(repriced.quote.taskType, 'convert_model'); assert.equal(repriced.quote.operationParams.format, 'FBX')
    assert.equal(repriced.quote.operationParams.fbxPreset, 'blender'); assert.equal(repriced.quote.requestedModel, null)
    assert.equal(s.ledger.data.quotes[operation.quote.quoteId].status, 'expired')

    const submitted = await s.service.submit(repriced.quote.quoteId)
    assert.equal(submitted.exitCode, 0, JSON.stringify(submitted.payload)); assert.equal(submitted.payload.status, 'accepted')
    const operationTaskId = submitted.payload.taskId
    const withOperation = s.usage(); const operationUsage = withOperation.find(item => item.task_id === operationTaskId)
    operationUsage.status = 'success'; operationUsage.progress = 100; s.setUsage(withOperation)
    await s.service.tick()

    const task = s.ledger.data.tasks[operationTaskId]
    assert.equal(task.status, 'succeeded'); assert.ok(task.artifacts.primaryPath); assert.match(task.artifacts.primaryPath, /model\.fbx$/)
    assert.equal(task.artifacts.modelPath, null); assert.ok(task.artifacts.downloadedAt)
    assert.equal((await s.service.claimOpen(operationTaskId)).shouldOpen, false)
    const downloadedAt = task.artifacts.downloadedAt
    await s.service.tick()
    assert.equal(s.ledger.data.tasks[operationTaskId].artifacts.downloadedAt, downloadedAt, 'a non-GLB success must not be downloaded again on every tick')
    const snap = s.service.snapshot({ quoteId: repriced.quote.quoteId })
    assert.equal(snap.task.primaryPath, task.artifacts.primaryPath); assert.equal(snap.task.modelPath, null)
    assert.equal(snap.quote.operation, 'convert')
  } finally { s.service.stop() }
})

test('UI service: rig-check success syncs diagnostics without attempting an artifact download or staying active', async () => {
  const s = await serviceSandbox()
  try {
    const generation = await s.service.quote({ prompt: 'source robot', model: 'tripo-v3.1' }, { cwd: s.root })
    await s.service.submit(generation.quote.quoteId)
    let items = s.usage(); items[0].status = 'success'; items[0].progress = 100; s.setUsage(items)
    await s.service.tick()
    assert.ok(s.ledger.data.tasks[TASK].artifacts?.downloadedAt)

    const check = await s.service.quote({ operation: 'rig-check', sourceTaskId: TASK, name: 'source robot rig check' }, { cwd: s.root, sessionId: 'session-rig-check' })
    assert.equal(check.quote.costKind, 'free'); assert.equal(check.quote.estimatedCredits, 0); assert.equal(check.quote.taskType, 'animate_prerigcheck')
    const submitted = await s.service.submit(check.quote.quoteId)
    assert.equal(submitted.exitCode, 0, JSON.stringify(submitted.payload)); assert.equal(submitted.payload.taskId, RIG_CHECK_TASK)

    items = s.usage(); const checkUsage = items.find(item => item.task_id === RIG_CHECK_TASK)
    checkUsage.status = 'success'; checkUsage.progress = 100; checkUsage.output = { riggable: true, rig_type: 'quadruped' }; s.setUsage(items)
    await s.service.tick()
    const task = s.ledger.data.tasks[RIG_CHECK_TASK]
    assert.equal(task.status, 'succeeded'); assert.equal(task.actualCredits, 0)
    assert.deepEqual(task.diagnostics, { riggable: true, rigType: 'quadruped' })
    assert.equal(task.artifacts?.downloadedAt, undefined, 'rig-check has no artifact to auto-download')
    assert.equal(s.service.needsDownload(task), false)
    assert.equal(s.service.activeWork(), false, 'a finished diagnostic must not keep the dock worker active forever')
    assert.equal((await s.service.claimOpen(RIG_CHECK_TASK)).shouldOpen, false)
    const snap = s.service.snapshot({ quoteId: check.quote.quoteId })
    assert.deepEqual(snap.task.diagnostics, { riggable: true, rigType: 'quadruped' }); assert.equal(snap.task.primaryPath, null)
    await s.service.tick()
    assert.equal(s.ledger.data.tasks[RIG_CHECK_TASK].artifacts, undefined)
  } finally { s.service.stop() }
})

test('UI service: smartsegment auto-downloads the segmented GLB and mask, preserves part labels, and exposes the GLB to the viewer', async () => {
  const s = await serviceSandbox()
  try {
    const generation = await s.service.quote({ prompt: 'source robot', model: 'tripo-v3.1' }, { cwd: s.root })
    await s.service.submit(generation.quote.quoteId)
    let items = s.usage(); items[0].status = 'success'; items[0].progress = 100; s.setUsage(items)
    await s.service.tick()
    assert.ok(s.ledger.data.tasks[TASK].artifacts?.downloadedAt)

    const smart = await s.service.quote({ operation: 'smartsegment', sourceTaskId: TASK, params: { granularity: 'coarse' }, name: 'source robot parts' }, { cwd: s.root, sessionId: 'session-smartsegment' })
    assert.equal(smart.quote.costKind, 'estimated'); assert.equal(smart.quote.estimatedCredits, 55); assert.equal(smart.quote.costSource, 'official-docs')
    assert.equal(smart.quote.taskType, 'smartsegment_model'); assert.equal(smart.quote.planSummary.dryRun, false)
    const submitted = await s.service.submit(smart.quote.quoteId)
    assert.equal(submitted.exitCode, 0, JSON.stringify(submitted.payload)); assert.equal(submitted.payload.taskId, SMARTSEGMENT_TASK)

    items = s.usage(); const smartUsage = items.find(item => item.task_id === SMARTSEGMENT_TASK)
    smartUsage.status = 'success'; smartUsage.progress = 100; smartUsage.output = { prompt: 'head, body, left arm, right arm, legs', seg_task_id: '99999999-9999-4999-8999-999999999999', model_task_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }; s.setUsage(items)
    await s.service.tick()
    const task = s.ledger.data.tasks[SMARTSEGMENT_TASK]
    assert.equal(task.status, 'succeeded'); assert.equal(task.actualCredits, 55)
    assert.deepEqual(task.diagnostics, { parts: ['head', 'body', 'left arm', 'right arm', 'legs'], innerSegTaskId: '99999999-9999-4999-8999-999999999999', innerModelTaskId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' })
    assert.match(task.artifacts.primaryPath, /seg_model\.glb$/); assert.equal(task.artifacts.modelPath, task.artifacts.primaryPath)
    assert.match(task.artifacts.previewPath, /mask\.png$/); assert.ok(task.artifacts.files.some(item => item.name === 'mask.png'))
    assert.equal(s.service.needsDownload(task), false); assert.equal(s.service.activeWork(), false)
    assert.equal((await s.service.claimOpen(SMARTSEGMENT_TASK)).shouldOpen, true)
    const snap = s.service.snapshot({ quoteId: smart.quote.quoteId })
    assert.equal(snap.task.primaryPath, task.artifacts.primaryPath); assert.equal(snap.task.previewPath, task.artifacts.previewPath)
    assert.deepEqual(snap.task.diagnostics.parts, ['head', 'body', 'left arm', 'right arm', 'legs'])
  } finally { s.service.stop() }
})

test('UI service: operation quotes preview the source GLB once, without submitting, and each new quote gets its own preview claim', async () => {
  const s = await serviceSandbox()
  try {
    const generation = await s.service.quote({ prompt: 'source robot', model: 'tripo-v3.1' }, { cwd: s.root })
    const generationPreview = await s.service.claimSourcePreview(generation.quote.quoteId)
    assert.equal(generationPreview.shouldOpen, false); assert.equal(generationPreview.reason, 'no-source-glb')
    await s.service.submit(generation.quote.quoteId)
    const items = s.usage(); items[0].status = 'success'; items[0].progress = 100; s.setUsage(items)
    await s.service.tick()
    assert.ok(s.ledger.data.tasks[TASK].artifacts?.modelPath)

    const operation = await s.service.quote({ operation: 'convert', sourceTaskId: TASK, params: { format: 'fbx' } }, { cwd: s.root, sessionId: 'session-preview' })
    const initial = s.service.snapshot({ quoteId: operation.quote.quoteId })
    assert.equal(initial.quote.sourcePreviewTaskId, TASK); assert.equal(initial.quote.sourcePreviewOpenedAt, null)
    const tasksBefore = Object.keys(s.ledger.data.tasks).length
    const claim = await s.service.claimSourcePreview(operation.quote.quoteId)
    assert.equal(claim.shouldOpen, true); assert.equal(claim.taskId, TASK); assert.equal(claim.preview, true)
    assert.equal(Object.keys(s.ledger.data.tasks).length, tasksBefore, 'preview must not create a task')
    const again = await s.service.claimSourcePreview(operation.quote.quoteId)
    assert.equal(again.shouldOpen, false); assert.equal(again.reason, 'already-opened')
    const afterClaim = s.service.snapshot({ quoteId: operation.quote.quoteId })
    assert.ok(afterClaim.quote.sourcePreviewOpenedAt); assert.equal(afterClaim.task, null)
    assert.equal(operation.quote.status, 'estimated')

    const repriced = await s.service.reprice(operation.quote.quoteId, {})
    assert.equal(repriced.quote.sourcePreviewTaskId, TASK); assert.equal(repriced.quote.sourcePreviewOpenedAt, null)
    assert.equal((await s.service.claimSourcePreview(repriced.quote.quoteId)).shouldOpen, true)
  } finally { s.service.stop() }
})
