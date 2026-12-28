/*
 * @gongch/Tripo3D Creator — original project: https://github.com/gongchunhui2018/dsh-tripo3d-creator
 * Copyright (C) 2026 Gongch
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply, __testing } from '../runtime.js'

const mock = new URL('./fixtures/mock-tripo.js', import.meta.url).pathname
const TASK = '11111111-1111-4111-8111-111111111111'
const RIG_CHECK_TASK = '33333333-3333-4333-8333-333333333333'
const RIG_TASK = '44444444-4444-4444-8444-444444444444'
const RETARGET_TASK = '55555555-5555-4555-8555-555555555555'
const SEGMENT_TASK = '66666666-6666-4666-8666-666666666666'
const COMPLETE_TASK = '77777777-7777-4777-8777-777777777777'
const SMARTSEGMENT_TASK = '88888888-8888-4888-8888-888888888888'

test('DSH host registers tools/skill/routes; tool quote + HTTP bridge + model download + viewer assets work end-to-end with mock CLI', async () => {
  const root = mkdtempSync(join(tmpdir(), 'tripo-wb-runtime-'))
  const mockDir = join(root, 'mock'); const usageFile = join(mockDir, 'usage.json'); const stateDir = join(root, 'state')
  mkdirSync(mockDir, { recursive: true }); writeFileSync(usageFile, '[]')
  const saved = {}
  for (const [key, value] of Object.entries({ TRIPO_WB_TRIO_BIN: mock, MOCK_DIR: mockDir, MOCK_USAGE_FILE: usageFile, MOCK_ESTIMATE: '20' })) { saved[key] = process.env[key]; process.env[key] = value }
  const tools = new Map(); const routes = []; const disposers = []; let provider
  const approvalCalls = []; let approvalOutcome = 'allowed-once'
  const ctx = {
    tools: { register(tool) { tools.set(tool.name, tool); return () => tools.delete(tool.name) } },
    skills: { registerProvider(p) { provider = p; return () => { provider = null } } },
    webServer: { register(route) { routes.push(route); return () => routes.splice(routes.indexOf(route), 1) } },
    connection: {}, workingDirectory: { async ensure() { return root } },
    approval: { async request(request) { approvalCalls.push(request); return approvalOutcome } },
    effect(fn) { const dispose = fn(); if (typeof dispose === 'function') disposers.push(dispose) },
  }
  let server
  try {
    apply(ctx, { stateDir, pollMs: 500, autoPoll: false, tripoBinary: mock })
    assert.deepEqual([...tools.keys()], ['tripo_wb_account', 'tripo_wb_quote', 'tripo_wb_submit', 'tripo_wb_status', 'tripo_wb_reconcile', 'tripo_wb_download'])
    assert.equal(routes[0].path, '/plugin-tripo-wb'); assert.equal(routes[0].kind, 'prefix')
    const skillProvider = provider(); const skill = await skillProvider.list(); assert.equal(skill[0].name, 'tripo-cli-workbench'); assert.equal(skill[0].rank, 600); assert.equal(skill[0].locator, 'tripo-cli-workbench')
    const loadedSkill = await skillProvider.get(skill[0]); assert.equal(loadedSkill.name, skill[0].name); assert.equal(loadedSkill.source, 'local'); assert.equal(loadedSkill.provider, 'tripo-cli-workbench'); assert.deepEqual(loadedSkill.invocation, { modelInvocable: true, userInvocable: true }); assert.match(loadedSkill.content, /tripo_wb_quote/)
    assert.equal(await skillProvider.get({ name: 'another-skill' }), undefined)
    assert.equal(__testing.STATIC_FILES.has('three/examples/jsm/loaders/GLTFLoader.js'), true)

    const exec = { agent: { id: 'session-test-1' }, callId: 'call-test-1', signal: new AbortController().signal }
    const account = await tools.get('tripo_wb_account').execute({}, exec)
    assert.equal(account.ok, true); assert.equal(account.account.balance, 600)
    const quoted = await tools.get('tripo_wb_quote').execute({ prompt: 'original ceramic cat', model: 'tripo-v3.1', name: 'ceramic cat' }, exec)
    assert.equal(quoted.ok, true); assert.equal(quoted.quote.estimatedCredits, 20); assert.equal(quoted.quote.status, 'estimated'); assert.equal(quoted.quote.displayName, 'ceramic cat')
    const quoteId = quoted.quote.quoteId
    const quoteTool = tools.get('tripo_wb_quote')
    const meta = quoteTool.output.presentationMeta({}, quoted)
    assert.deepEqual({ ...meta, ok: true }, { version: 1, kind: 'quote', quoteId, ok: true, autoOpen: true })

    server = createServer((req, res) => routes[0].handler(req, res)); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    const base = `http://127.0.0.1:${server.address().port}`
    const getJson = async (path, init) => { const r = await fetch(base + path, init); return { status: r.status, headers: r.headers, body: await r.json() } }
    const snap1 = await getJson(`/plugin-tripo-wb/state?quoteId=${quoteId}`)
    assert.equal(snap1.status, 200); assert.equal(snap1.body.quote.status, 'estimated'); assert.equal(snap1.body.quote.estimatedCredits, 20); assert.equal(snap1.body.task, null)
    const dock1 = await getJson('/plugin-tripo-wb/dock?sessionId=session-test-1')
    assert.equal(dock1.status, 200); assert.equal(dock1.body.quote.quoteId, quoteId); assert.equal(dock1.body.quote.status, 'estimated'); assert.equal(dock1.body.task, null)
    assert.equal((await getJson('/plugin-tripo-wb/dock?sessionId=another-session')).body.quote, null)
    assert.equal((await getJson('/plugin-tripo-wb/dock')).status, 400)
    // The browser bridge is no longer a paid-approval back door.
    const oldApprove = await getJson('/plugin-tripo-wb/action', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'approve', quoteId }) })
    assert.equal(oldApprove.status, 403); assert.equal(oldApprove.body.error.code, 'NATIVE_APPROVAL_REQUIRED')
    assert.equal((await getJson(`/plugin-tripo-wb/state?quoteId=${quoteId}`)).body.quote.status, 'estimated')
    const channel = ctx.approval; ctx.approval = undefined
    const noChannel = await tools.get('tripo_wb_submit').execute({ quoteId }, exec)
    assert.equal(noChannel.ok, false); assert.equal(noChannel.approval, 'unavailable'); assert.equal(noChannel.error.code, 'APPROVAL_UNAVAILABLE')
    assert.equal((await getJson(`/plugin-tripo-wb/state?quoteId=${quoteId}`)).body.quote.status, 'estimated'); ctx.approval = channel

    // A denied or unavailable native approval never reaches the paid submit.
    approvalOutcome = 'rejected'
    const denied = await tools.get('tripo_wb_submit').execute({ quoteId }, exec)
    assert.equal(denied.ok, false); assert.equal(denied.status, 'not_submitted'); assert.equal(denied.approval, 'rejected'); assert.equal(denied.error.code, 'USER_REJECTED')
    assert.equal((await getJson(`/plugin-tripo-wb/state?quoteId=${quoteId}`)).body.quote.status, 'estimated')
    approvalOutcome = 'unavailable'
    const unavailable = await tools.get('tripo_wb_submit').execute({ quoteId }, exec)
    assert.equal(unavailable.ok, false); assert.equal(unavailable.approval, 'unavailable'); assert.equal(unavailable.error.code, 'APPROVAL_UNAVAILABLE')
    assert.equal((await getJson(`/plugin-tripo-wb/state?quoteId=${quoteId}`)).body.task, null)

    // Only allowed-once submits. The approval request carries the exact call,
    // agent, credit amount and human-readable title.
    approvalOutcome = 'allowed-once'
    const submitted = await tools.get('tripo_wb_submit').execute({ quoteId }, exec)
    assert.equal(submitted.ok, true); assert.equal(submitted.status, 'accepted'); assert.equal(submitted.taskId, TASK); assert.equal(submitted.approval, 'allowed-once'); assert.equal(submitted.exitCode, 0)
    assert.equal(approvalCalls.length, 3)
    const approvalRequest = approvalCalls[2]
    assert.equal(approvalRequest.agent, exec.agent); assert.equal(approvalRequest.callId, exec.callId); assert.equal(approvalRequest.toolName, 'tripo_wb_submit'); assert.equal(approvalRequest.signal, exec.signal)
    assert.match(approvalRequest.displayReason.zh, /20/); assert.match(approvalRequest.displayReason.zh, /ceramic cat/); assert.match(approvalRequest.displayReason.en, /20.*ceramic cat/i)
    assert.match(approvalRequest.displayReason.zh, /tripo-v3\.1/); assert.match(approvalRequest.displayReason.zh, /贴图开启，PBR 关闭/); assert.match(approvalRequest.displayReason.en, /texture on, PBR off/i)
    const submitMeta = tools.get('tripo_wb_submit').output.presentationMeta({ quoteId }, submitted)
    assert.equal(submitMeta.autoOpen, false); assert.equal(submitMeta.taskId, TASK)
    const snap2 = await getJson(`/plugin-tripo-wb/state?quoteId=${quoteId}`); assert.equal(snap2.body.quote.status, 'accepted'); assert.equal(snap2.body.task.status, 'queued')
    // Replaying an accepted quote is blocked before a new approval panel is shown.
    approvalOutcome = 'allowed-once'
    const replay = await tools.get('tripo_wb_submit').execute({ quoteId }, exec)
    assert.equal(replay.ok, false); assert.equal(replay.error.code, 'QUOTE_NOT_SUBMITTABLE'); assert.equal(approvalCalls.length, 3)

    const items = JSON.parse(readFileSync(usageFile, 'utf8')); items[0].status = 'success'; items[0].progress = 100; items[0].credits_consumed = 20; writeFileSync(usageFile, JSON.stringify(items))
    const status = await tools.get('tripo_wb_status').execute({ taskId: TASK }, exec)
    assert.equal(status.task.status, 'succeeded'); assert.equal(status.task.actualCredits, 20)
    assert.equal(tools.get('tripo_wb_status').output.presentationMeta({ taskId: TASK }, status).autoOpen, false)
    const dl = await tools.get('tripo_wb_download').execute({ taskId: TASK }, exec)
    assert.equal(dl.ok, true); assert.ok(existsSync(dl.modelPath)); assert.equal(dl.actualCredits, 20)
    const snap3 = await getJson(`/plugin-tripo-wb/state?taskId=${TASK}`)
    assert.equal(snap3.body.task.status, 'succeeded'); assert.ok(snap3.body.task.modelPath); assert.equal(snap3.body.presented, false)

    const model = await fetch(`${base}/plugin-tripo-wb/model?taskId=${TASK}`)
    assert.equal(model.status, 200); assert.equal(model.headers.get('content-type'), 'model/gltf-binary'); const bytes = Buffer.from(await model.arrayBuffer()); assert.equal(bytes.subarray(0, 4).toString(), 'glTF'); assert.ok(bytes.length > 4)
    const preview = await fetch(`${base}/plugin-tripo-wb/preview?taskId=${TASK}`)
    assert.equal(preview.status, 200); assert.equal(preview.headers.get('content-type'), 'image/jpeg')
    const claim = await getJson('/plugin-tripo-wb/action', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'claim-open', taskId: TASK }) })
    assert.equal(claim.body.shouldOpen, true)
    const claim2 = await getJson('/plugin-tripo-wb/action', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'claim-open', taskId: TASK }) })
    assert.equal(claim2.body.shouldOpen, false); assert.equal(claim2.body.reason, 'already-opened')
    const snap4 = await getJson(`/plugin-tripo-wb/state?taskId=${TASK}`); assert.equal(snap4.body.presented, true)

    // The input-dock snapshot follows the Session's quote through success, is
    // dismissible, and a dismissed newest quote never resurrects an older one.
    const dockDone = await getJson('/plugin-tripo-wb/dock?sessionId=session-test-1')
    assert.equal(dockDone.body.quote.quoteId, quoteId); assert.equal(dockDone.body.task.status, 'succeeded'); assert.equal(dockDone.body.task.modelPath, dl.modelPath)
    const dismissed = await getJson('/plugin-tripo-wb/action', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'dock-dismiss', quoteId }) })
    assert.equal(dismissed.status, 200); assert.equal(dismissed.body.ok, true)
    assert.equal((await getJson('/plugin-tripo-wb/dock?sessionId=session-test-1')).body.quote, null)
    const quotedAgain = await tools.get('tripo_wb_quote').execute({ prompt: 'second dock quote', model: 'tripo-v3.1' }, exec)
    assert.equal(quotedAgain.ok, true)
    assert.equal((await getJson('/plugin-tripo-wb/dock?sessionId=session-test-1')).body.quote.quoteId, quotedAgain.quote.quoteId)
    const dismissedAgain = await getJson('/plugin-tripo-wb/action', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'dock-dismiss', quoteId: quotedAgain.quote.quoteId }) })
    assert.equal(dismissedAgain.body.ok, true)
    assert.equal((await getJson('/plugin-tripo-wb/dock?sessionId=session-test-1')).body.quote, null)

    // PBR is a real quote/submit parameter and PBR implies texture. Changing
    // settings re-estimates into a new quote; the old quote is invalidated.
    const pbrQuote = await tools.get('tripo_wb_quote').execute({ prompt: 'pbr ceramic cat', model: 'tripo-v3.1', texture: false, pbr: true, name: 'PBR Ceramic' }, exec)
    assert.equal(pbrQuote.ok, true); assert.equal(pbrQuote.quote.texture, true); assert.equal(pbrQuote.quote.pbr, true); assert.equal(pbrQuote.quote.displayName, 'PBR Ceramic')
    const pbrQuoteId = pbrQuote.quote.quoteId
    const repriced = await getJson('/plugin-tripo-wb/action', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'reprice', quoteId: pbrQuoteId, model: 'tripo-v3.5', texture: false, pbr: true }) })
    assert.equal(repriced.status, 200); assert.equal(repriced.body.ok, true)
    const repricedQuote = repriced.body.quote
    assert.notEqual(repricedQuote.quoteId, pbrQuoteId); assert.equal(repricedQuote.requestedModel, 'tripo-v3.5'); assert.equal(repricedQuote.texture, true); assert.equal(repricedQuote.pbr, true); assert.equal(repricedQuote.displayName, 'PBR Ceramic')
    assert.equal((await getJson(`/plugin-tripo-wb/state?quoteId=${pbrQuoteId}`)).body.quote.status, 'expired')
    assert.equal((await getJson('/plugin-tripo-wb/dock?sessionId=session-test-1')).body.quote.quoteId, repricedQuote.quoteId)
    const stale = await tools.get('tripo_wb_submit').execute({ quoteId: pbrQuoteId }, exec)
    assert.equal(stale.ok, false); assert.equal(stale.error.code, 'QUOTE_NOT_SUBMITTABLE'); assert.equal(approvalCalls.length, 3)
    const bare = await getJson('/plugin-tripo-wb/action', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'reprice', quoteId: repricedQuote.quoteId, texture: false, pbr: false }) })
    assert.equal(bare.body.ok, true); assert.equal(bare.body.quote.texture, false); assert.equal(bare.body.quote.pbr, false); assert.equal(bare.body.quote.requestedModel, 'tripo-v3.5')

    // Logged-out users still get a free local estimate; login completes via
    // the official CLI device grant, then the same quote settings are repriced.
    process.env.MOCK_AUTH = '0'
    try {
      const guest = await tools.get('tripo_wb_quote').execute({ prompt: 'guest ceramic cat', model: 'tripo-v3.1' }, exec)
      assert.equal(guest.ok, true); assert.equal(guest.quote.needsLogin, true); assert.equal(guest.quote.region, null); assert.equal(guest.quote.balanceAtQuote, null); assert.equal(guest.account, null)
      assert.equal((await getJson('/plugin-tripo-wb/dock?sessionId=session-test-1')).body.quote.quoteId, guest.quote.quoteId)
      const guestSubmit = await tools.get('tripo_wb_submit').execute({ quoteId: guest.quote.quoteId }, exec)
      assert.equal(guestSubmit.ok, false); assert.equal(guestSubmit.error.code, 'LOGIN_REQUIRED'); assert.equal(approvalCalls.length, 3)
      const loginStart = await getJson('/plugin-tripo-wb/action', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'login-start', quoteId: guest.quote.quoteId, region: 'cn' }) })
      assert.equal(loginStart.status, 200); assert.equal(loginStart.body.status, 'pending'); assert.equal(loginStart.body.userCode, 'MOCK-CN'); assert.match(loginStart.body.verificationUrl, /cli-auth/)
      const stillPending = await getJson('/plugin-tripo-wb/action', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'login-complete', quoteId: guest.quote.quoteId, region: 'cn' }) })
      assert.equal(stillPending.body.status, 'pending')
      writeFileSync(join(mockDir, 'login-approved'), '1')
      const loggedIn = await getJson('/plugin-tripo-wb/action', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'login-complete', quoteId: guest.quote.quoteId, region: 'cn' }) })
      assert.equal(loggedIn.body.status, 'logged_in'); assert.equal(loggedIn.body.account.balance, 600)
      const rebound = await getJson('/plugin-tripo-wb/action', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'reprice', quoteId: guest.quote.quoteId, model: 'tripo-v3.1', texture: true, pbr: false }) })
      assert.equal(rebound.body.ok, true); assert.equal(rebound.body.quote.needsLogin, false); assert.equal(rebound.body.quote.region, 'cn'); assert.equal(rebound.body.quote.profile, 'default')
    } finally { delete process.env.MOCK_AUTH }

    // Processing operations reuse the same approval/submit/download pipeline.
    // Tripo CLI returns no numeric estimate here: the approval must say so and
    // must never render the cost as null, NaN, free or zero.
    const operationQuote = await tools.get('tripo_wb_quote').execute({
      operation: 'convert', sourceTaskId: TASK, params: { format: 'fbx', fbxPreset: 'blender' }, name: 'Ceramic FBX',
    }, exec)
    assert.equal(operationQuote.ok, true); assert.equal(operationQuote.quote.operation, 'convert'); assert.equal(operationQuote.quote.costKind, 'unknown')
    assert.equal(operationQuote.quote.estimatedCredits, null); assert.equal(operationQuote.quote.sourceTaskId, TASK); assert.equal(operationQuote.quote.taskType, 'convert_model')
    assert.equal(operationQuote.quote.sourcePreviewTaskId, TASK); assert.equal(operationQuote.quote.sourcePreviewOpenedAt, null)
    assert.match(operationQuote.text, /费用未预估/); assert.doesNotMatch(operationQuote.text, /null|NaN/)
    assert.equal(approvalCalls.length, 3)
    // A presentation-only claim opens the original GLB before editing; it does
    // not submit, approve, charge or create a task, and only fires once.
    const previewClaim = await getJson('/plugin-tripo-wb/action', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'claim-source-preview', quoteId: operationQuote.quote.quoteId }) })
    assert.equal(previewClaim.status, 200); assert.equal(previewClaim.body.shouldOpen, true); assert.equal(previewClaim.body.taskId, TASK); assert.equal(previewClaim.body.preview, true)
    const previewAgain = await getJson('/plugin-tripo-wb/action', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'claim-source-preview', quoteId: operationQuote.quote.quoteId }) })
    assert.equal(previewAgain.body.shouldOpen, false); assert.equal(previewAgain.body.reason, 'already-opened')
    const previewSnap = await getJson(`/plugin-tripo-wb/state?quoteId=${operationQuote.quote.quoteId}`)
    assert.equal(previewSnap.body.quote.sourcePreviewTaskId, TASK); assert.ok(previewSnap.body.quote.sourcePreviewOpenedAt)
    assert.equal(previewSnap.body.task, null); assert.equal(approvalCalls.length, 3)
    const operationSubmitted = await tools.get('tripo_wb_submit').execute({ quoteId: operationQuote.quote.quoteId }, exec)
    assert.equal(operationSubmitted.ok, true); assert.equal(operationSubmitted.status, 'accepted'); assert.equal(operationSubmitted.taskId, '22222222-2222-4222-8222-222222222222')
    assert.equal(approvalCalls.length, 4)
    const operationApproval = approvalCalls[3]
    assert.match(operationApproval.displayReason.zh, /未返回该操作的估价/); assert.match(operationApproval.displayReason.zh, /实际费用以任务结算为准/)
    assert.match(operationApproval.displayReason.en, /no numeric estimate/i); assert.doesNotMatch(`${operationApproval.reason} ${operationApproval.displayReason.zh} ${operationApproval.displayReason.en}`, /null|NaN|undefined/)
    const operationTaskId = operationSubmitted.taskId
    const operationItems = JSON.parse(readFileSync(usageFile, 'utf8'))
    const operationUsage = operationItems.find(item => item.task_id === operationTaskId)
    operationUsage.status = 'success'; operationUsage.progress = 100; writeFileSync(usageFile, JSON.stringify(operationItems))
    const operationDownload = await tools.get('tripo_wb_download').execute({ taskId: operationTaskId }, exec)
    assert.equal(operationDownload.ok, true); assert.match(operationDownload.primaryPath, /model\.fbx$/); assert.equal(operationDownload.modelPath, null)
    assert.ok(existsSync(operationDownload.primaryPath)); assert.match(operationDownload.text, /产物已保存/)
    const operationClaim = await getJson('/plugin-tripo-wb/action', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'claim-open', taskId: operationTaskId }) })
    assert.equal(operationClaim.body.shouldOpen, false, 'non-GLB operation output must not be pushed into the GLB viewer')

    // Rig-check is the documented free diagnostic. It uses the same approval
    // pipeline, then syncs riggable/rig_type without trying to download a model.
    approvalOutcome = 'allowed-once'
    const checkQuote = await tools.get('tripo_wb_quote').execute({ operation: 'rig-check', sourceTaskId: TASK, name: 'Ceramic rig check' }, exec)
    assert.equal(checkQuote.ok, true); assert.equal(checkQuote.quote.costKind, 'free'); assert.equal(checkQuote.quote.estimatedCredits, 0)
    assert.equal(checkQuote.quote.taskType, 'animate_prerigcheck'); assert.equal(checkQuote.quote.operationLabel, '绑定检测')
    assert.match(checkQuote.text, /免费/); assert.doesNotMatch(checkQuote.text, /null|NaN/)
    const checkSubmitted = await tools.get('tripo_wb_submit').execute({ quoteId: checkQuote.quote.quoteId }, exec)
    assert.equal(checkSubmitted.ok, true); assert.equal(checkSubmitted.taskId, RIG_CHECK_TASK)
    const checkApproval = approvalCalls.at(-1)
    assert.match(checkApproval.displayReason.zh, /确认执行免费操作/); assert.match(checkApproval.displayReason.zh, /绑定检测/)
    assert.match(checkApproval.displayReason.en, /riggability and recommended body type/i); assert.match(checkApproval.displayReason.en, /no credits are charged/i)
    const checkItems = JSON.parse(readFileSync(usageFile, 'utf8')); const checkUsage = checkItems.find(item => item.task_id === RIG_CHECK_TASK)
    checkUsage.status = 'success'; checkUsage.progress = 100; writeFileSync(usageFile, JSON.stringify(checkItems))
    const checkStatus = await tools.get('tripo_wb_status').execute({ taskId: RIG_CHECK_TASK }, exec)
    assert.deepEqual(checkStatus.task.diagnostics, { riggable: true, rigType: 'biped' }); assert.equal(checkStatus.task.actualCredits, 0)
    assert.match(checkStatus.text, /可绑定.*推荐 biped/)
    assert.equal(checkStatus.task.primaryPath, null)

    // Rigging requires an explicit body type and shows the resolved rig model
    // in both the quote parameters and the native approval.
    const rigQuote = await tools.get('tripo_wb_quote').execute({ operation: 'rig', sourceTaskId: TASK, params: { rigType: 'biped' }, name: 'Ceramic rig' }, exec)
    assert.equal(rigQuote.ok, true); assert.equal(rigQuote.quote.costKind, 'unknown'); assert.equal(rigQuote.quote.taskType, 'animate_rig')
    assert.equal(rigQuote.quote.operationParams.model, 'v3.0-20260909'); assert.match(rigQuote.text, /费用未预估/)
    const rigSubmitted = await tools.get('tripo_wb_submit').execute({ quoteId: rigQuote.quote.quoteId }, exec)
    assert.equal(rigSubmitted.ok, true); assert.equal(rigSubmitted.taskId, RIG_TASK)
    const rigApproval = approvalCalls.at(-1)
    assert.match(rigApproval.displayReason.zh, /参数：绑定体型 biped/); assert.match(rigApproval.displayReason.zh, /Rig 模型 v3\.0-20260909/)
    assert.match(rigApproval.displayReason.en, /rig type biped, rig model v3\.0-20260909, output GLB/i)
    assert.doesNotMatch(`${rigApproval.reason} ${rigApproval.displayReason.zh} ${rigApproval.displayReason.en}`, /null|NaN|undefined/)
    const rigItems = JSON.parse(readFileSync(usageFile, 'utf8')); const rigUsage = rigItems.find(item => item.task_id === RIG_TASK)
    rigUsage.status = 'success'; rigUsage.progress = 100; rigUsage.credits_consumed = 12; writeFileSync(usageFile, JSON.stringify(rigItems))
    assert.equal((await tools.get('tripo_wb_status').execute({ taskId: RIG_TASK }, exec)).task.status, 'succeeded')

    // Retarget consumes the succeeded rig task id (not a file path) and exposes
    // every animation plus its count in the approval.
    const retargetQuote = await tools.get('tripo_wb_quote').execute({
      operation: 'retarget', sourceTaskId: RIG_TASK, params: { animations: ['preset:idle', 'preset:walk'] }, name: 'Ceramic walk',
    }, exec)
    assert.equal(retargetQuote.ok, true); assert.equal(retargetQuote.quote.costKind, 'unknown'); assert.equal(retargetQuote.quote.taskType, 'animate_retarget')
    assert.equal(retargetQuote.quote.planSummary.animationCount, 2); assert.match(retargetQuote.text, /费用未预估/)
    const retargetSubmitted = await tools.get('tripo_wb_submit').execute({ quoteId: retargetQuote.quote.quoteId }, exec)
    assert.equal(retargetSubmitted.ok, true); assert.equal(retargetSubmitted.taskId, RETARGET_TASK)
    const retargetApproval = approvalCalls.at(-1)
    assert.match(retargetApproval.displayReason.zh, /应用预设动画/); assert.match(retargetApproval.displayReason.zh, /动画 preset:idle、preset:walk/); assert.match(retargetApproval.displayReason.zh, /动画数量 2/)
    assert.match(retargetApproval.displayReason.en, /2 animation\(s\): preset:idle, preset:walk/i)
    assert.doesNotMatch(`${retargetApproval.reason} ${retargetApproval.displayReason.zh} ${retargetApproval.displayReason.en}`, /null|NaN|undefined/)

    // Segment creates a mesh_segmentation task; complete accepts only that task
    // type and both are priced as unknown by the CLI dry-run.
    const segmentQuote = await tools.get('tripo_wb_quote').execute({ operation: 'segment', sourceTaskId: TASK, params: { granularity: 'detailed', splitByConnectivity: false }, name: 'Ceramic parts' }, exec)
    assert.equal(segmentQuote.ok, true); assert.equal(segmentQuote.quote.costKind, 'unknown'); assert.equal(segmentQuote.quote.taskType, 'mesh_segmentation')
    const segmentSubmitted = await tools.get('tripo_wb_submit').execute({ quoteId: segmentQuote.quote.quoteId }, exec)
    assert.equal(segmentSubmitted.ok, true); assert.equal(segmentSubmitted.taskId, SEGMENT_TASK)
    const segmentApproval = approvalCalls.at(-1)
    assert.match(segmentApproval.displayReason.zh, /分割粒度 detailed/); assert.match(segmentApproval.displayReason.zh, /按连通分量拆分 关闭/)
    assert.match(segmentApproval.displayReason.en, /granularity detailed, split by connectivity off/i)
    const segmentItems = JSON.parse(readFileSync(usageFile, 'utf8')); const segmentUsage = segmentItems.find(item => item.task_id === SEGMENT_TASK)
    segmentUsage.status = 'success'; segmentUsage.progress = 100; writeFileSync(usageFile, JSON.stringify(segmentItems))
    assert.equal((await tools.get('tripo_wb_status').execute({ taskId: SEGMENT_TASK }, exec)).task.status, 'succeeded')
    const completeQuote = await tools.get('tripo_wb_quote').execute({ operation: 'complete', sourceTaskId: SEGMENT_TASK, params: { completionMode: 'quick_cap' }, name: 'Ceramic completed' }, exec)
    assert.equal(completeQuote.ok, true); assert.equal(completeQuote.quote.taskType, 'mesh_completion'); assert.equal(completeQuote.quote.costKind, 'unknown')
    const completeSubmitted = await tools.get('tripo_wb_submit').execute({ quoteId: completeQuote.quote.quoteId }, exec)
    assert.equal(completeSubmitted.ok, true); assert.equal(completeSubmitted.taskId, COMPLETE_TASK)
    const completeApproval = approvalCalls.at(-1)
    assert.match(completeApproval.displayReason.zh, /补洞模式 快速封口/); assert.match(completeApproval.displayReason.en, /completion mode quick_cap/i)

    // Smartsegment has no dry-run; its quote uses the documented list price and
    // the approval says so explicitly instead of implying a CLI estimate.
    const smartQuote = await tools.get('tripo_wb_quote').execute({ operation: 'smartsegment', sourceTaskId: TASK, params: { granularity: 'fine', hint: 'separate head, body, legs' }, name: 'Ceramic smart parts' }, exec)
    assert.equal(smartQuote.ok, true); assert.equal(smartQuote.quote.costKind, 'estimated'); assert.equal(smartQuote.quote.estimatedCredits, 55); assert.equal(smartQuote.quote.costSource, 'official-docs')
    assert.equal(smartQuote.quote.taskType, 'smartsegment_model'); assert.equal(smartQuote.quote.planSummary.dryRun, false)
    assert.match(smartQuote.text, /官方文档列价 55/); assert.match(smartQuote.text, /没有 dry-run/)
    const smartSubmitted = await tools.get('tripo_wb_submit').execute({ quoteId: smartQuote.quote.quoteId }, exec)
    assert.equal(smartSubmitted.ok, true); assert.equal(smartSubmitted.taskId, SMARTSEGMENT_TASK)
    const smartApproval = approvalCalls.at(-1)
    assert.match(smartApproval.displayReason.zh, /按 Tripo 官方文档列价 55 积分/); assert.match(smartApproval.displayReason.zh, /该命令没有 dry-run/)
    assert.match(smartApproval.displayReason.en, /documented list price/i); assert.match(smartApproval.displayReason.en, /no dry-run/i)
    assert.match(smartApproval.displayReason.en, /hint: separate head, body, legs/i)
    assert.doesNotMatch(`${smartApproval.reason} ${smartApproval.displayReason.zh} ${smartApproval.displayReason.en}`, /null|NaN|undefined/)
    const smartItems = JSON.parse(readFileSync(usageFile, 'utf8')); const smartUsage = smartItems.find(item => item.task_id === SMARTSEGMENT_TASK)
    smartUsage.status = 'success'; smartUsage.progress = 100; writeFileSync(usageFile, JSON.stringify(smartItems))
    const smartStatus = await tools.get('tripo_wb_status').execute({ taskId: SMARTSEGMENT_TASK }, exec)
    assert.deepEqual(smartStatus.task.diagnostics.parts, ['head', 'body', 'legs']); assert.match(smartStatus.text, /分件：head、body、legs/)
    assert.equal(smartStatus.task.actualCredits, 55)

    const page = await fetch(`${base}/plugin-tripo-wb/viewer`); assert.equal(page.status, 200); assert.match(page.headers.get('content-type'), /text\/html/); const html = await page.text(); assert.match(html, /importmap/); assert.match(html, /assets\/viewer\.js/)
    const js = await fetch(`${base}/plugin-tripo-wb/assets/viewer.js`); assert.equal(js.status, 200); assert.match(js.headers.get('content-type'), /javascript/); assert.match(await js.text(), /GLTFLoader/)
    const logo = await fetch(`${base}/plugin-tripo-wb/assets/tripo-logo-mark.svg`); assert.equal(logo.status, 200); assert.match(logo.headers.get('content-type'), /image\/svg\+xml/); const logoText = await logo.text(); assert.match(logoText, /viewBox="0 0 100 100"/); assert.match(logoText, /#F8CF00/)
    const three = await fetch(`${base}/plugin-tripo-workbench/assets/../package.json`); assert.equal(three.status, 404)
    const traversal = await fetch(`${base}/plugin-tripo-wb/assets/..%2Fpackage.json`); assert.equal(traversal.status, 404)
    const cross = await getJson('/plugin-tripo-wb/action', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://evil.example' }, body: JSON.stringify({ action: 'account' }) }); assert.equal(cross.status, 403)
    const noType = await fetch(`${base}/plugin-tripo-wb/action`, { method: 'POST', body: '{}' }); assert.equal(noType.status, 415)
    assert.equal((await getJson('/plugin-tripo-wb/state?quoteId=not-a-uuid')).status, 400)
  } finally {
    if (server) await new Promise(resolve => server.close(resolve))
    for (const dispose of disposers.reverse()) { try { await dispose() } catch {} }
    for (const [key, value] of Object.entries(saved)) { if (value === undefined) delete process.env[key]; else process.env[key] = value }
  }
})
