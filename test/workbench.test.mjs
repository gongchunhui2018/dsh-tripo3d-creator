/*
 * @gongch/Tripo3D Creator — original project: https://github.com/gongchunhui2018/dsh-tripo3d-creator
 * Copyright (C) 2026 Gongch
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseCliJson, structuredCliError } from '../src/tripo-runner.js'

const pkg = dirname(dirname(fileURLToPath(import.meta.url)))
const bin = join(pkg, 'bin', 'tripo-wb.js')
const mock = join(pkg, 'test', 'fixtures', 'mock-tripo.js')
const TASK = '11111111-1111-4111-8111-111111111111'
const RIG_CHECK_TASK = '33333333-3333-4333-8333-333333333333'
const RIG_TASK = '44444444-4444-4444-8444-444444444444'
const RETARGET_TASK = '55555555-5555-4555-8555-555555555555'
const SEGMENT_TASK = '66666666-6666-4666-8666-666666666666'
const COMPLETE_TASK = '77777777-7777-4777-8777-777777777777'
const SMARTSEGMENT_TASK = '88888888-8888-4888-8888-888888888888'

function sandbox(extra = {}) {
  const root = mkdtempSync(join(tmpdir(), 'tripo-wb-test-'))
  const mockDir = join(root, 'mock'); const stateDir = join(root, 'state'); const usageFile = join(mockDir, 'usage.json')
  mkdirSync(mockDir, { recursive: true })
  writeFileSync(usageFile, '[]')
  const env = { ...process.env, TRIPO_WB_TRIO_BIN: mock, TRIPO_WB_STATE_DIR: stateDir, MOCK_DIR: mockDir, MOCK_USAGE_FILE: usageFile, ...extra }
  const run = (args, override = {}) => {
    const result = spawnSync(process.execPath, [bin, ...args], { cwd: root, env: { ...env, ...override }, encoding: 'utf8' })
    let json
    try { json = JSON.parse(result.stdout) } catch { json = undefined }
    return { code: result.status, stdout: result.stdout, stderr: result.stderr, json }
  }
  const calls = () => { const file = join(mockDir, 'calls.jsonl'); return existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line)) : [] }
  const usage = () => JSON.parse(readFileSync(usageFile, 'utf8'))
  const setUsage = items => writeFileSync(usageFile, JSON.stringify(items))
  const ledger = () => JSON.parse(readFileSync(join(stateDir, 'ledger.json'), 'utf8'))
  return { root, mockDir, stateDir, usageFile, run, calls, usage, setUsage, ledger }
}

function seedSucceededSource(s, name = 'source robot') {
  const q = s.run(['quote', '--prompt', name]).json.quote
  const submitted = s.run(['submit', q.quoteId, '--approve', q.quoteId])
  assert.equal(submitted.code, 0, submitted.stdout)
  const items = s.usage(); items[0].status = 'success'; items[0].progress = 100; s.setUsage(items)
  const downloaded = s.run(['download', TASK])
  assert.equal(downloaded.code, 0, downloaded.stdout)
  return q
}

test('parseCliJson accepts pure JSON and last structured line, rejects junk', () => {
  assert.deepEqual(parseCliJson('{"task_id":"x"}\n'), { task_id: 'x' })
  assert.deepEqual(parseCliJson('log line\n{"status":"queued"}\n'), { status: 'queued' })
  assert.equal(parseCliJson('plain text'), undefined)
  assert.deepEqual(structuredCliError({ exitCode: 5, stderr: 'noise', data: { exit_code: 5, api_code: 2008, http_status: 400, error: 'policy', request_id: 'req' } }), { exitCode: 5, apiCode: 2008, httpStatus: 400, message: 'policy', suggestion: null, requestId: 'req' })
})

test('account reports API wallet only and never calls a paid command', () => {
  const s = sandbox()
  const r = s.run(['account'])
  assert.equal(r.code, 0); assert.equal(r.json.ok, true)
  assert.equal(r.json.account.balance, 600); assert.equal(r.json.account.region, 'cn'); assert.equal(r.json.account.profile, 'default')
  assert.match(r.json.account.wallet, /API credits only/)
  assert.deepEqual(s.calls().map(c => c.argv), [['--json', 'whoami'], ['--json', 'balance']])
  for (const c of s.calls()) { assert.equal(c.clientApp, 'deepseek'); assert.equal(c.channel, 'deepseek_plugin') }
})

test('text quote is a free local dry-run with explicit estimate and expiry', () => {
  const s = sandbox()
  const r = s.run(['quote', '--prompt', 'an original retro robot', '--model', 'tripo-v3.1', '--name', 'retro robot 01'])
  assert.equal(r.code, 0, r.stdout)
  const q = r.json.quote
  assert.equal(q.status, 'estimated'); assert.equal(q.inputKind, 'text'); assert.equal(q.estimatedCredits, 30)
  assert.equal(q.texture, true); assert.equal(q.pbr, false); assert.equal(q.model, 'tripo-v3.1'); assert.ok(Date.parse(q.expiresAt) > Date.parse(q.createdAt))
  assert.equal(s.ledger().quotes[q.quoteId].status, 'estimated')
  const make = s.calls().find(c => c.argv.includes('make'))
  assert.ok(make.argv.includes('--dry-run')); assert.ok(!make.argv.includes('--yes')); assert.ok(!make.argv.includes('--no-wait'))
  assert.equal(s.usage().length, 0)
})

test('quote rejects ambiguous inputs without touching the API', () => {
  const s = sandbox()
  for (const args of [['quote'], ['quote', '--prompt', 'x', '--front', 'a.jpg'], ['quote', '--back', 'a.jpg'], ['quote', '--prompt', 'x', '--model', '']]) {
    const r = s.run(args)
    assert.equal(r.code, 2, JSON.stringify(r.json)); assert.equal(r.json.ok, false); assert.equal(r.json.error.code, 'INVALID_INPUT')
  }
  assert.equal(s.calls().length, 0)
})

test('multi-view keeps original bytes under role-hinted filenames and warns when back is missing', () => {
  const s = sandbox()
  for (const name of ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']) writeFileSync(join(s.root, name), Buffer.from(`original-${name}-bytes`))
  const missing = s.run(['quote', '--front', 'a.jpg', '--left', 'b.jpg', '--right', 'c.jpg'])
  assert.equal(missing.code, 0, missing.stdout)
  assert.equal(missing.json.quote.inputKind, 'multiview'); assert.deepEqual(missing.json.quote.input.views.map(v => v.role), ['front', 'left', 'right'])
  assert.ok(missing.json.quote.advisories.some(a => a.startsWith('MISSING_BACK_VIEW')))
  assert.ok(missing.json.quote.advisories.some(a => a.includes('missing view slots: back')))
  const dir = join(s.stateDir, 'inputs', missing.json.quote.quoteId)
  for (const [role, original] of [['front', 'a.jpg'], ['left', 'b.jpg'], ['right', 'c.jpg']]) assert.deepEqual(readFileSync(join(dir, `${role}.jpg`)), readFileSync(join(s.root, original)))
  const full = s.run(['quote', '--front', 'a.jpg', '--left', 'b.jpg', '--back', 'd.jpg', '--right', 'c.jpg'])
  assert.equal(full.code, 0, full.stdout)
  assert.ok(!full.json.quote.advisories.some(a => a.startsWith('MISSING_BACK_VIEW')))
  const make = s.calls().filter(c => c.argv.includes('make')).at(-1)
  assert.deepEqual(make.argv.slice(make.argv.indexOf('--') + 1).map(p => p.split('/').pop()), ['front.jpg', 'left.jpg', 'back.jpg', 'right.jpg'])
  const single = s.run(['quote', '--front', 'a.jpg'])
  assert.equal(single.json.quote.inputKind, 'image'); assert.ok(!single.json.quote.advisories.some(a => a.startsWith('MISSING_BACK_VIEW')))
})

test('submit requires exact approval, is single-use, and retains a real accepted task id', () => {
  const s = sandbox()
  const q = s.run(['quote', '--prompt', 'original robot']).json.quote
  const noApproval = s.run(['submit', q.quoteId])
  assert.equal(noApproval.code, 2); assert.equal(noApproval.json.error.code, 'APPROVAL_REQUIRED')
  const wrong = s.run(['submit', q.quoteId, '--approve', 'not-the-quote'])
  assert.equal(wrong.code, 2); assert.equal(wrong.json.error.code, 'APPROVAL_REQUIRED')
  assert.equal(s.calls().filter(c => c.argv.includes('make') && !c.argv.includes('--dry-run')).length, 0)
  const ok = s.run(['submit', q.quoteId, '--approve', q.quoteId])
  assert.equal(ok.code, 0, ok.stdout); assert.equal(ok.json.status, 'accepted'); assert.equal(ok.json.taskId, TASK); assert.equal(ok.json.task.status, 'queued')
  assert.equal(s.ledger().quotes[q.quoteId].status, 'accepted'); assert.equal(s.ledger().tasks[TASK].status, 'queued')
  const paid = s.calls().filter(c => c.argv.includes('make') && !c.argv.includes('--dry-run'))
  assert.equal(paid.length, 1)
  for (const flag of ['--no-wait', '--yes', '--no-open', '--json']) assert.ok(paid[0].argv.includes(flag), flag)
  for (const flag of ['--dry-run', '--quiet']) assert.ok(!paid[0].argv.includes(flag), flag)
  assert.equal(s.usage().length, 1)
  const again = s.run(['submit', q.quoteId, '--approve', q.quoteId])
  assert.notEqual(again.code, 0); assert.equal(again.json.error.code, 'QUOTE_NOT_SUBMITTABLE')
  assert.equal(s.calls().filter(c => c.argv.includes('make') && !c.argv.includes('--dry-run')).length, 1)
})

test('content policy rejection is terminal, surfaces provider details, and never invites replay', () => {
  const s = sandbox({ MOCK_SUBMIT: 'reject_policy' })
  const q = s.run(['quote', '--prompt', 'blocked prompt']).json.quote
  const r = s.run(['submit', q.quoteId, '--approve', q.quoteId])
  assert.equal(r.code, 5, r.stdout); assert.equal(r.json.ok, false); assert.equal(r.json.status, 'rejected')
  assert.equal(r.json.error.code, 'PROVIDER_REJECTED'); assert.equal(r.json.error.category, 'content_policy'); assert.equal(r.json.error.charged, false)
  assert.equal(r.json.error.provider.apiCode, 2008); assert.equal(r.json.error.provider.httpStatus, 400); assert.equal(r.json.error.provider.requestId, 'mock-request-policy-2008')
  assert.match(r.json.error.message, /content policy/i)
  assert.equal(s.ledger().quotes[q.quoteId].status, 'rejected'); assert.deepEqual(s.ledger().tasks, {}); assert.equal(s.usage().length, 0)
  const again = s.run(['submit', q.quoteId, '--approve', q.quoteId])
  assert.notEqual(again.code, 0); assert.equal(again.json.error.code, 'QUOTE_NOT_SUBMITTABLE')
  assert.equal(s.calls().filter(c => c.argv.includes('make') && !c.argv.includes('--dry-run')).length, 1)
})

test('uncertain network result is reconciled from usage without resubmitting', () => {
  const s = sandbox({ MOCK_SUBMIT: 'network_uncertain', MOCK_ACCEPT_ON_NETWORK: '1' })
  const q = s.run(['quote', '--prompt', 'original robot']).json.quote
  const r = s.run(['submit', q.quoteId, '--approve', q.quoteId])
  assert.equal(r.code, 7, r.stdout); assert.equal(r.json.status, 'uncertain'); assert.equal(r.json.error.code, 'SUBMISSION_UNCERTAIN'); assert.equal(s.ledger().tasks[TASK], undefined)
  const rec = s.run(['reconcile', q.quoteId])
  assert.equal(rec.code, 0, rec.stdout); assert.equal(rec.json.recovered, true); assert.equal(rec.json.status, 'accepted'); assert.equal(rec.json.task.taskId, TASK); assert.equal(rec.json.task.status, 'running')
  assert.equal(s.ledger().quotes[q.quoteId].status, 'accepted'); assert.equal(s.ledger().tasks[TASK].status, 'running')
  const again = s.run(['reconcile', q.quoteId]); assert.equal(again.json.alreadyAccepted, true)
  const replay = s.run(['submit', q.quoteId, '--approve', q.quoteId]); assert.notEqual(replay.code, 0)
  assert.equal(s.calls().filter(c => c.argv.includes('make') && !c.argv.includes('--dry-run')).length, 1)
})

test('reconcile with no visible new task keeps uncertain and does not create or charge anything', () => {
  const s = sandbox({ MOCK_SUBMIT: 'network_uncertain', MOCK_ACCEPT_ON_NETWORK: '0' })
  const q = s.run(['quote', '--prompt', 'original robot']).json.quote
  assert.equal(s.run(['submit', q.quoteId, '--approve', q.quoteId]).code, 7)
  const rec = s.run(['reconcile', q.quoteId])
  assert.equal(rec.code, 0, rec.stdout); assert.equal(rec.json.recovered, false); assert.equal(rec.json.status, 'uncertain'); assert.match(rec.json.message, /Do not resubmit/)
  assert.equal(s.ledger().quotes[q.quoteId].status, 'uncertain'); assert.deepEqual(s.ledger().tasks, {})
  assert.equal(s.calls().filter(c => c.argv.includes('make') && !c.argv.includes('--dry-run')).length, 1)
})

test('exit 0 without task id is still uncertain, never accepted', () => {
  const s = sandbox({ MOCK_SUBMIT: 'success_without_id' })
  const q = s.run(['quote', '--prompt', 'original robot']).json.quote
  const r = s.run(['submit', q.quoteId, '--approve', q.quoteId])
  assert.equal(r.code, 7); assert.equal(r.json.status, 'uncertain'); assert.deepEqual(s.ledger().tasks, {})
  assert.equal(s.run(['reconcile', q.quoteId]).json.recovered, true)
})

test('quote with insufficient wallet stays unsubmitted and reports balance, not provider error', () => {
  const s = sandbox({ MOCK_BALANCE: '5', MOCK_WHOAMI_BALANCE: '5' })
  const qr = s.run(['quote', '--prompt', 'original robot'])
  assert.equal(qr.code, 0); assert.equal(qr.json.quote.estimatedCredits, 30); assert.ok(qr.json.quote.advisories.some(a => a.includes('lower than')))
  const q = qr.json.quote
  const r = s.run(['submit', q.quoteId, '--approve', q.quoteId])
  assert.equal(r.code, 4); assert.equal(r.json.error.code, 'INSUFFICIENT_BALANCE'); assert.equal(s.ledger().quotes[q.quoteId].status, 'estimated')
  assert.equal(s.calls().filter(c => c.argv.includes('make') && !c.argv.includes('--dry-run')).length, 0)
})

test('status syncs monotonic provider state, settles credits, and download preserves raw bytes plus corrected preview alias', () => {
  const s = sandbox({ MOCK_ESTIMATE: '20' })
  const q = s.run(['quote', '--prompt', 'original robot']).json.quote
  const done = s.run(['submit', q.quoteId, '--approve', q.quoteId]); assert.equal(done.code, 0, done.stdout)
  for (const [progress, status] of [[10, 'running'], [55, 'running'], [100, 'success']]) {
    const items = s.usage(); items[0].status = status; items[0].progress = progress; if (status === 'success') items[0].credits_consumed = 20; s.setUsage(items)
    const sync = s.run(['status', TASK]); assert.equal(sync.code, 0, sync.stdout)
    assert.equal(sync.json.synced[0].progress, progress); assert.equal(sync.json.synced[0].status, status === 'success' ? 'succeeded' : 'running')
  }
  const out = join(s.root, 'artifacts', 'robot')
  const d = s.run(['download', TASK, '--out-dir', out])
  assert.equal(d.code, 0, d.stdout)
  assert.equal(d.json.modelPath, join(out, 'model.glb')); assert.equal(d.json.previewPath, join(out, 'generated_image.jpeg')); assert.equal(d.json.actualCredits, 20)
  assert.equal(readFileSync(d.json.modelPath).subarray(0, 4).toString(), 'glTF')
  assert.equal(d.json.formatMismatches.length, 1)
  const mismatch = d.json.formatMismatches[0]
  assert.equal(mismatch.file, 'preview.png'); assert.equal(mismatch.declaredMime, 'image/png'); assert.equal(mismatch.actualMime, 'image/webp'); assert.equal(mismatch.correctedFile, 'preview.webp')
  assert.deepEqual(readFileSync(mismatch.correctedPath), readFileSync(join(out, 'preview.png')))
  assert.equal(statSync(mismatch.correctedPath).isFile(), true)
  const task = s.ledger().tasks[TASK]; assert.equal(task.status, 'succeeded'); assert.equal(task.actualCredits, 20); assert.equal(task.artifacts.modelPath, join(out, 'model.glb'))
  assert.equal(s.ledger().quotes[q.quoteId].actualCredits, 20)
  assert.equal(s.run(['tasks']).json.tasks.length, 1)
  assert.equal(s.run(['show', q.quoteId]).json.task.actualCredits, 20)
})

test('expired or account-mismatched quotes are blocked locally with no submit', () => {
  const s = sandbox({ TRIPO_WB_QUOTE_TTL_MS: '1' })
  const q = s.run(['quote', '--prompt', 'original robot']).json.quote
  const expired = s.run(['submit', q.quoteId, '--approve', q.quoteId])
  assert.equal(expired.code, 2); assert.equal(expired.json.error.code, 'QUOTE_NOT_SUBMITTABLE'); assert.equal(expired.json.error.details.status, 'expired')
  assert.equal(s.calls().filter(c => c.argv.includes('make') && !c.argv.includes('--dry-run')).length, 0)
  const s2 = sandbox()
  const q2 = s2.run(['quote', '--prompt', 'original robot']).json.quote
  const changed = s2.run(['submit', q2.quoteId, '--approve', q2.quoteId], { MOCK_PROFILE: 'other' })
  assert.equal(changed.code, 3); assert.equal(changed.json.error.code, 'ACCOUNT_CHANGED')
  assert.equal(s2.calls().filter(c => c.argv.includes('make') && !c.argv.includes('--dry-run')).length, 0)
})

test('guest quote is a free local estimate and cannot be submitted until it is rebound after login', () => {
  const s = sandbox({ MOCK_AUTH: '0' })
  const r = s.run(['quote', '--prompt', 'original guest cat', '--model', 'tripo-v3.1'])
  assert.equal(r.code, 0, r.stdout)
  const q = r.json.quote
  assert.equal(q.needsLogin, true); assert.equal(q.authState, 'not-authenticated')
  assert.equal(q.estimatedCredits, 30); assert.equal(q.region, null); assert.equal(q.balanceAtQuote, null); assert.equal(r.json.account, null)
  assert.ok(s.calls().some(c => c.argv.includes('make') && c.argv.includes('--dry-run')))
  const blocked = s.run(['submit', q.quoteId, '--approve', q.quoteId])
  assert.equal(blocked.code, 3); assert.equal(blocked.json.error.code, 'LOGIN_REQUIRED')
  assert.equal(s.usage().length, 0)

  const invalid = sandbox({ MOCK_AUTH: 'invalid' }).run(['quote', '--prompt', 'invalid login cat'])
  assert.equal(invalid.code, 0); assert.equal(invalid.json.quote.needsLogin, true); assert.equal(invalid.json.quote.authState, 'invalid-credentials')
})

test('texture, convert, decimate and UV quotes plan from a succeeded ledger task and never estimate null as zero', () => {
  const s = sandbox()
  seedSucceededSource(s)
  const cases = [
    { operation: 'texture', params: { textureQuality: 'detailed', pbr: true }, taskType: 'texture_model', endpoint: '/v3/models/texture', command: ['model', 'texture'] },
    { operation: 'convert', params: { format: 'fbx', fbxPreset: 'blender' }, taskType: 'convert_model', endpoint: '/v3/models/convert', command: ['model', 'convert'] },
    { operation: 'decimate', params: { faceLimit: 5000, quad: true, bake: false }, taskType: 'highpoly_to_lowpoly', endpoint: '/v3/mesh/decimate', command: ['mesh', 'decimate'] },
    { operation: 'uv', params: { bake: false, exportOrientation: '+x' }, taskType: 'mesh_uv', endpoint: '/v3/mesh/uv', command: ['mesh', 'uv'] },
  ]
  const usageCount = s.usage().length
  for (const item of cases) {
    const r = s.run(['quote', '--operation', item.operation, '--source-task', TASK, '--params', JSON.stringify(item.params), '--name', `robot ${item.operation}`])
    assert.equal(r.code, 0, r.stdout)
    const q = r.json.quote
    assert.equal(q.operation, item.operation); assert.equal(q.operationLabel, { texture: '重新贴图', convert: '转换格式', decimate: '减面', uv: '重新展开 UV' }[item.operation])
    assert.equal(q.status, 'estimated'); assert.equal(q.inputKind, 'task'); assert.equal(q.sourceTaskId, TASK)
    assert.equal(q.costKind, 'unknown'); assert.equal(q.estimatedCredits, null)
    assert.equal(q.taskType, item.taskType); assert.equal(q.operationParams[item.operation === 'convert' ? 'format' : item.operation === 'texture' ? 'textureQuality' : item.operation === 'decimate' ? 'faceLimit' : 'bake'], item.operation === 'convert' ? 'FBX' : item.operation === 'texture' ? 'detailed' : item.operation === 'decimate' ? 5000 : false)
    assert.equal(q.endpoint, item.endpoint); assert.equal(q.planSummary.steps.at(-1).taskType, item.taskType)
    assert.match(q.pricing, /no numeric estimate/i)
    assert.ok(s.calls().some(call => {
      if (!call.argv.includes('--dry-run')) return false
      return item.operation === 'texture'
        ? call.argv.includes('model') && call.argv.includes('texture')
        : call.argv.includes('make') && call.argv.some(arg => String(arg).startsWith(item.operation))
    }))
  }
  assert.equal(s.usage().length, usageCount, 'quoting an operation must not submit it')

  const invalidParam = s.run(['quote', '--operation', 'convert', '--source-task', TASK, '--params', '{"format":"FBX","madeUp":true}'])
  assert.equal(invalidParam.code, 2); assert.equal(invalidParam.json.error.code, 'INVALID_INPUT')
  const missingFormat = s.run(['quote', '--operation', 'convert', '--source-task', TASK])
  assert.equal(missingFormat.code, 2); assert.equal(missingFormat.json.error.code, 'INVALID_INPUT')
  const badSource = s.run(['quote', '--operation', 'uv', '--source-task', '99999999-9999-4999-8999-999999999999'])
  assert.equal(badSource.code, 2); assert.equal(badSource.json.error.code, 'INVALID_INPUT')
})

test('unknown-cost operation submits once through the direct CLI command and downloads a non-GLB primary artifact', () => {
  const s = sandbox()
  seedSucceededSource(s)
  const quoted = s.run(['quote', '--operation', 'convert', '--source-task', TASK, '--params', '{"format":"fbx","fbxPreset":"blender"}', '--name', 'robot fbx'])
  assert.equal(quoted.code, 0, quoted.stdout)
  const q = quoted.json.quote
  assert.equal(s.calls().filter(call => call.argv.includes('convert') && !call.argv.includes('--dry-run')).length, 0, 'quote must not submit')
  const submitted = s.run(['submit', q.quoteId, '--approve', q.quoteId])
  assert.equal(submitted.code, 0, submitted.stdout)
  assert.equal(submitted.json.status, 'accepted'); assert.equal(submitted.json.taskId, '22222222-2222-4222-8222-222222222222')
  const direct = s.calls().find(call => call.argv.includes('convert') && !call.argv.includes('--dry-run'))
  assert.ok(direct.argv.includes('model')); assert.ok(direct.argv.includes('--format')); assert.ok(direct.argv.includes('FBX')); assert.ok(direct.argv.includes('--fbx-preset')); assert.ok(direct.argv.includes('blender'))
  assert.equal(s.calls().filter(call => call.argv.includes('convert') && !call.argv.includes('--dry-run')).length, 1, 'only one paid submit')

  const items = s.usage(); const operation = items.find(item => item.task_id === submitted.json.taskId)
  assert.equal(operation.type, 'convert_model'); assert.equal(operation.format, 'fbx')
  operation.status = 'success'; operation.progress = 100; s.setUsage(items)
  const status = s.run(['status', submitted.json.taskId])
  assert.equal(status.code, 0, status.stdout); assert.equal(status.json.synced[0].status, 'succeeded')
  const download = s.run(['download', submitted.json.taskId])
  assert.equal(download.code, 0, download.stdout)
  assert.match(download.json.primaryPath, /model\.fbx$/); assert.equal(download.json.modelPath, null)
  assert.equal(readFileSync(download.json.primaryPath, 'utf8'), 'MOCK FBX OUTPUT\n')
  const shown = s.run(['show', submitted.json.taskId])
  assert.equal(shown.json.task.primaryPath, download.json.primaryPath); assert.equal(shown.json.task.modelPath, null)
})

test('unknown-cost operations are blocked locally when the API wallet is empty', () => {
  const s = sandbox()
  seedSucceededSource(s)
  const quoted = s.run(['quote', '--operation', 'texture', '--source-task', TASK, '--params', '{"textureQuality":"standard"}'])
  assert.equal(quoted.code, 0, quoted.stdout)
  const q = quoted.json.quote
  const blocked = s.run(['submit', q.quoteId, '--approve', q.quoteId], { MOCK_BALANCE: '0' })
  assert.equal(blocked.code, 4, blocked.stdout); assert.equal(blocked.json.error.code, 'INSUFFICIENT_BALANCE')
  assert.equal(blocked.json.error.details.costKind, 'unknown')
  assert.equal(s.ledger().quotes[q.quoteId].status, 'estimated')
  assert.equal(s.calls().filter(call => call.argv.includes('texture') && !call.argv.includes('--dry-run')).length, 0, 'empty balance must not submit')
})

test('an uncertain operation submission reconciles by its operation task type and is never resubmitted', () => {
  const s = sandbox()
  seedSucceededSource(s)
  const quoted = s.run(['quote', '--operation', 'uv', '--source-task', TASK, '--params', '{"bake":false}'])
  assert.equal(quoted.code, 0, quoted.stdout)
  const q = quoted.json.quote
  assert.equal(q.taskType, 'mesh_uv')
  const uncertain = s.run(['submit', q.quoteId, '--approve', q.quoteId], { MOCK_SUBMIT: 'network_uncertain', MOCK_ACCEPT_ON_NETWORK: '1' })
  assert.equal(uncertain.code, 7, uncertain.stdout); assert.equal(uncertain.json.status, 'uncertain')
  assert.equal(s.ledger().quotes[q.quoteId].status, 'uncertain')
  const submittedCalls = () => s.calls().filter(call => call.argv.includes('mesh') && call.argv.includes('uv') && !call.argv.includes('--dry-run'))
  assert.equal(submittedCalls().length, 1)
  const replay = s.run(['submit', q.quoteId, '--approve', q.quoteId])
  assert.notEqual(replay.code, 0); assert.equal(replay.json.error.code, 'QUOTE_NOT_SUBMITTABLE'); assert.equal(submittedCalls().length, 1)
  const recovered = s.run(['reconcile', q.quoteId])
  assert.equal(recovered.code, 0, recovered.stdout); assert.equal(recovered.json.recovered, true)
  assert.equal(recovered.json.task.taskId, '22222222-2222-4222-8222-222222222222')
  assert.equal(recovered.json.task.type, 'mesh_uv')
  assert.equal(submittedCalls().length, 1, 'reconcile must not submit again')
})

test('rig-check is a free diagnostic operation with no downloadable model and exposes riggable/rig_type', () => {
  const s = sandbox()
  seedSucceededSource(s)
  const usageBefore = s.usage().length
  const quoted = s.run(['quote', '--operation', 'rig-check', '--source-task', TASK, '--name', 'dog rig check'])
  assert.equal(quoted.code, 0, quoted.stdout)
  const q = quoted.json.quote
  assert.equal(q.operation, 'rig-check'); assert.equal(q.operationLabel, '绑定检测'); assert.equal(q.status, 'estimated')
  assert.equal(q.costKind, 'free'); assert.equal(q.estimatedCredits, 0); assert.equal(q.taskType, 'animate_prerigcheck')
  assert.match(q.pricing, /documents rig-check as free/i)
  assert.ok(q.advisories.some(item => item.startsWith('FREE_DIAGNOSTIC')))
  assert.deepEqual(q.operationParams, {})
  assert.equal(s.usage().length, usageBefore, 'rig-check quote must not submit its diagnostic task')
  assert.ok(s.calls().some(call => call.argv.includes('--dry-run') && call.argv.includes('make') && call.argv.includes('rig-check')))

  const submitted = s.run(['submit', q.quoteId, '--approve', q.quoteId], { MOCK_RIG_TYPE: 'quadruped' })
  assert.equal(submitted.code, 0, submitted.stdout)
  assert.equal(submitted.json.status, 'accepted'); assert.equal(submitted.json.taskId, RIG_CHECK_TASK)
  const items = s.usage(); const check = items.find(item => item.task_id === RIG_CHECK_TASK)
  assert.equal(check.type, 'animate_prerigcheck'); assert.equal(check.credits_consumed, 0)
  assert.deepEqual(check.output, { riggable: true, rig_type: 'quadruped' })
  assert.equal(s.calls().filter(call => call.argv.includes('anim') && call.argv.includes('check') && !call.argv.includes('--dry-run')).length, 1)
  assert.equal(s.calls().filter(call => call.argv.includes('check') && call.argv.includes('--dry-run')).length, 0, 'direct anim check has no dry-run option')

  check.status = 'success'; check.progress = 100; s.setUsage(items)
  const status = s.run(['status', RIG_CHECK_TASK])
  assert.equal(status.code, 0, status.stdout); assert.equal(status.json.synced[0].status, 'succeeded')
  assert.deepEqual(status.json.synced[0].diagnostics, { riggable: true, rigType: 'quadruped' })
  assert.equal(status.json.synced[0].actualCredits, 0)
  assert.deepEqual(s.run(['show', RIG_CHECK_TASK]).json.task.diagnostics, { riggable: true, rigType: 'quadruped' })
  const download = s.run(['download', RIG_CHECK_TASK])
  assert.equal(download.code, 2, download.stdout); assert.equal(download.json.error.code, 'NO_ARTIFACTS')
  assert.equal(s.calls().filter(call => call.argv.includes(RIG_CHECK_TASK) && call.argv.includes('--download')).length, 0, 'diagnostic must not attempt artifact download')
  const invalid = s.run(['quote', '--operation', 'rig-check', '--source-task', TASK, '--params', '{"madeUp":true}'])
  assert.equal(invalid.code, 2); assert.equal(invalid.json.error.code, 'INVALID_INPUT')
})

test('rig requires an explicit body type, resolves the rig model, submits once, and downloads FBX when requested', () => {
  const s = sandbox()
  seedSucceededSource(s)
  const missingType = s.run(['quote', '--operation', 'rig', '--source-task', TASK, '--params', '{}'])
  assert.equal(missingType.code, 2, missingType.stdout); assert.equal(missingType.json.error.code, 'INVALID_INPUT')
  assert.match(missingType.json.error.message, /rigType is required/)
  const invalidSpec = s.run(['quote', '--operation', 'rig', '--source-task', TASK, '--params', '{"rigType":"quadruped","spec":"mixamo"}'])
  assert.equal(invalidSpec.code, 2); assert.equal(invalidSpec.json.error.code, 'INVALID_INPUT')
  const invalidModel = s.run(['quote', '--operation', 'rig', '--source-task', TASK, '--params', '{"rigType":"quadruped","model":"v1.0"}'])
  assert.equal(invalidModel.code, 2); assert.equal(invalidModel.json.error.code, 'INVALID_INPUT')

  const quoted = s.run(['quote', '--operation', 'rig', '--source-task', TASK, '--params', '{"rigType":"quadruped","outFormat":"fbx"}', '--name', 'dog rig fbx'])
  assert.equal(quoted.code, 0, quoted.stdout)
  const q = quoted.json.quote
  assert.equal(q.operation, 'rig'); assert.equal(q.operationLabel, '绑定骨骼'); assert.equal(q.costKind, 'unknown'); assert.equal(q.estimatedCredits, null)
  assert.equal(q.taskType, 'animate_rig'); assert.equal(q.endpoint, '/v3/animations/rig')
  assert.equal(q.sourcePreviewTaskId, TASK)
  assert.deepEqual(q.operationParams, { rigType: 'quadruped', model: 'v2.5-20260210', outFormat: 'fbx' })
  assert.ok(s.calls().some(call => call.argv.includes('--dry-run') && call.argv.some(arg => String(arg).startsWith('rig:model=v2.5-20260210'))))

  const submitted = s.run(['submit', q.quoteId, '--approve', q.quoteId])
  assert.equal(submitted.code, 0, submitted.stdout); assert.equal(submitted.json.taskId, RIG_TASK)
  const direct = s.calls().find(call => call.argv.includes('anim') && call.argv.includes('rig') && !call.argv.includes('--dry-run'))
  assert.ok(direct.argv.includes('--rig-type')); assert.ok(direct.argv.includes('quadruped')); assert.ok(direct.argv.includes('--model')); assert.ok(direct.argv.includes('v2.5-20260210')); assert.ok(direct.argv.includes('--out-format')); assert.ok(direct.argv.includes('fbx'))
  assert.equal(s.calls().filter(call => call.argv.includes('anim') && call.argv.includes('rig') && !call.argv.includes('--dry-run')).length, 1)

  const items = s.usage(); const rig = items.find(item => item.task_id === RIG_TASK)
  assert.equal(rig.type, 'animate_rig'); assert.equal(rig.format, 'fbx')
  rig.status = 'success'; rig.progress = 100; s.setUsage(items)
  assert.equal(s.run(['status', RIG_TASK]).json.synced[0].status, 'succeeded')
  const download = s.run(['download', RIG_TASK])
  assert.equal(download.code, 0, download.stdout); assert.match(download.json.primaryPath, /model\.fbx$/); assert.equal(download.json.modelPath, null)
  assert.equal(readFileSync(download.json.primaryPath, 'utf8'), 'MOCK FBX OUTPUT\n')
  const fromFbx = s.run(['quote', '--operation', 'convert', '--source-task', RIG_TASK, '--params', '{"format":"GLTF"}', '--name', 'from fbx source'])
  assert.equal(fromFbx.code, 0, fromFbx.stdout); assert.equal(fromFbx.json.quote.sourcePreviewTaskId, null, 'sources without a validated GLB must not request a right-side preview')
})

test('retarget requires a succeeded rig task, validates 1–5 animations, and quotes each preset with a dry-run before one submit', () => {
  const s = sandbox()
  seedSucceededSource(s)
  const notRig = s.run(['quote', '--operation', 'retarget', '--source-task', TASK, '--params', '{"animations":["preset:walk"]}'])
  assert.equal(notRig.code, 2, notRig.stdout); assert.equal(notRig.json.error.code, 'INVALID_SOURCE_TASK')

  const rigQuote = s.run(['quote', '--operation', 'rig', '--source-task', TASK, '--params', '{"rigType":"biped"}']).json.quote
  const rigSubmitted = s.run(['submit', rigQuote.quoteId, '--approve', rigQuote.quoteId])
  assert.equal(rigSubmitted.code, 0, rigSubmitted.stdout)
  const items = s.usage(); const rig = items.find(item => item.task_id === RIG_TASK)
  rig.status = 'success'; rig.progress = 100; s.setUsage(items)
  assert.equal(s.run(['status', RIG_TASK]).json.synced[0].status, 'succeeded')

  const missing = s.run(['quote', '--operation', 'retarget', '--source-task', RIG_TASK])
  assert.equal(missing.code, 2); assert.equal(missing.json.error.code, 'INVALID_INPUT')
  const tooMany = s.run(['quote', '--operation', 'retarget', '--source-task', RIG_TASK, '--params', JSON.stringify({ animations: ['preset:idle', 'preset:walk', 'preset:run', 'preset:jump', 'preset:dive', 'preset:climb'] })])
  assert.equal(tooMany.code, 2); assert.equal(tooMany.json.error.code, 'INVALID_INPUT')
  const duplicate = s.run(['quote', '--operation', 'retarget', '--source-task', RIG_TASK, '--params', '{"animations":["preset:walk","preset:walk"]}'])
  assert.equal(duplicate.code, 2); assert.equal(duplicate.json.error.code, 'INVALID_INPUT')
  const badName = s.run(['quote', '--operation', 'retarget', '--source-task', RIG_TASK, '--params', '{"animations":["walk"]}'])
  assert.equal(badName.code, 2); assert.equal(badName.json.error.code, 'INVALID_INPUT')

  const quoted = s.run(['quote', '--operation', 'retarget', '--source-task', RIG_TASK, '--params', '{"animations":["preset:idle","preset:walk"],"outFormat":"glb"}', '--name', 'dog walk'])
  assert.equal(quoted.code, 0, quoted.stdout)
  const q = quoted.json.quote
  assert.equal(q.operation, 'retarget'); assert.equal(q.operationLabel, '应用预设动画'); assert.equal(q.costKind, 'unknown'); assert.equal(q.estimatedCredits, null)
  assert.equal(q.taskType, 'animate_retarget'); assert.equal(q.endpoint, '/v3/animations/retarget')
  assert.deepEqual(q.operationParams, { animations: ['preset:idle', 'preset:walk'], outFormat: 'glb', animateInPlace: false })
  assert.equal(q.planSummary.animationCount, 2)
  assert.ok(q.advisories.some(item => item.includes('validated 2 animations separately')))
  assert.equal(s.calls().filter(call => call.argv.includes('make') && call.argv.some(arg => String(arg).startsWith('retarget:preset:')) && call.argv.includes('--dry-run')).length, 2)
  assert.equal(s.calls().filter(call => call.argv.includes('anim') && call.argv.includes('retarget') && !call.argv.includes('--dry-run')).length, 0, 'retarget quote must not submit')

  const submitted = s.run(['submit', q.quoteId, '--approve', q.quoteId])
  assert.equal(submitted.code, 0, submitted.stdout); assert.equal(submitted.json.taskId, RETARGET_TASK)
  const retargetCalls = s.calls().filter(call => call.argv.includes('anim') && call.argv.includes('retarget') && !call.argv.includes('--dry-run'))
  assert.equal(retargetCalls.length, 1); assert.ok(retargetCalls[0].argv.includes('--animation')); assert.ok(retargetCalls[0].argv.includes('preset:idle')); assert.ok(retargetCalls[0].argv.includes('preset:walk'))
  const withRetarget = s.usage(); const retarget = withRetarget.find(item => item.task_id === RETARGET_TASK)
  assert.equal(retarget.type, 'animate_retarget'); assert.equal(retarget.format, 'glb')
  retarget.status = 'success'; retarget.progress = 100; s.setUsage(withRetarget)
  assert.equal(s.run(['status', RETARGET_TASK]).json.synced[0].status, 'succeeded')
  const download = s.run(['download', RETARGET_TASK])
  assert.equal(download.code, 0, download.stdout); assert.match(download.json.primaryPath, /model\.glb$/); assert.equal(download.json.primaryPath, download.json.modelPath)
})

test('segment splits a model, then complete accepts only the succeeded mesh_segmentation task and both download GLB', () => {
  const s = sandbox()
  seedSucceededSource(s)
  const notSegment = s.run(['quote', '--operation', 'complete', '--source-task', TASK, '--params', '{"completionMode":"quick_cap"}'])
  assert.equal(notSegment.code, 2, notSegment.stdout); assert.equal(notSegment.json.error.code, 'INVALID_SOURCE_TASK')
  const badGranularity = s.run(['quote', '--operation', 'segment', '--source-task', TASK, '--params', '{"granularity":"ultra"}'])
  assert.equal(badGranularity.code, 2); assert.equal(badGranularity.json.error.code, 'INVALID_INPUT')

  const segmentQuote = s.run(['quote', '--operation', 'segment', '--source-task', TASK, '--params', '{"granularity":"detailed","splitByConnectivity":false}', '--name', 'dog parts'])
  assert.equal(segmentQuote.code, 0, segmentQuote.stdout)
  const segment = segmentQuote.json.quote
  assert.equal(segment.operation, 'segment'); assert.equal(segment.operationLabel, '分割模型')
  assert.equal(segment.costKind, 'unknown'); assert.equal(segment.estimatedCredits, null); assert.equal(segment.costSource, 'cli-dry-run')
  assert.equal(segment.taskType, 'mesh_segmentation'); assert.equal(segment.endpoint, '/v3/mesh/segment')
  assert.deepEqual(segment.operationParams, { granularity: 'detailed', splitByConnectivity: false })
  assert.ok(s.calls().some(call => call.argv.includes('--dry-run') && call.argv.some(arg => String(arg).startsWith('segment:model=v2.0-20260430'))))
  const segmentSubmitted = s.run(['submit', segment.quoteId, '--approve', segment.quoteId])
  assert.equal(segmentSubmitted.code, 0, segmentSubmitted.stdout); assert.equal(segmentSubmitted.json.taskId, SEGMENT_TASK)
  const segmentDirect = s.calls().find(call => call.argv.includes('mesh') && call.argv.includes('segment') && !call.argv.includes('--dry-run'))
  assert.ok(segmentDirect.argv.includes('--model')); assert.ok(segmentDirect.argv.includes('v2.0-20260430'))
  assert.ok(segmentDirect.argv.includes('segmentation_granularity=detailed')); assert.ok(segmentDirect.argv.includes('split_by_connectivity=false'))
  assert.equal(s.calls().filter(call => call.argv.includes('mesh') && call.argv.includes('segment') && !call.argv.includes('--dry-run')).length, 1)

  const items = s.usage(); const segmentUsage = items.find(item => item.task_id === SEGMENT_TASK)
  assert.equal(segmentUsage.type, 'mesh_segmentation')
  segmentUsage.status = 'success'; segmentUsage.progress = 100; s.setUsage(items)
  assert.equal(s.run(['status', SEGMENT_TASK]).json.synced[0].status, 'succeeded')
  const segmentDownload = s.run(['download', SEGMENT_TASK])
  assert.equal(segmentDownload.code, 0, segmentDownload.stdout); assert.match(segmentDownload.json.primaryPath, /model\.glb$/); assert.equal(segmentDownload.json.modelPath, segmentDownload.json.primaryPath)

  const badCompletion = s.run(['quote', '--operation', 'complete', '--source-task', SEGMENT_TASK, '--params', '{"completionMode":"magic"}'])
  assert.equal(badCompletion.code, 2); assert.equal(badCompletion.json.error.code, 'INVALID_INPUT')
  const completeQuote = s.run(['quote', '--operation', 'complete', '--source-task', SEGMENT_TASK, '--params', '{"completionMode":"quick_cap"}', '--name', 'dog complete'])
  assert.equal(completeQuote.code, 0, completeQuote.stdout)
  const complete = completeQuote.json.quote
  assert.equal(complete.operation, 'complete'); assert.equal(complete.operationLabel, '补洞')
  assert.equal(complete.costKind, 'unknown'); assert.equal(complete.taskType, 'mesh_completion'); assert.equal(complete.endpoint, '/v3/mesh/complete')
  assert.deepEqual(complete.operationParams, { completionMode: 'quick_cap' })
  assert.ok(s.calls().some(call => call.argv.includes('--dry-run') && call.argv.includes(SEGMENT_TASK) && call.argv.some(arg => String(arg).startsWith('complete:completion_mode=quick_cap'))))
  const completeSubmitted = s.run(['submit', complete.quoteId, '--approve', complete.quoteId])
  assert.equal(completeSubmitted.code, 0, completeSubmitted.stdout); assert.equal(completeSubmitted.json.taskId, COMPLETE_TASK)
  const completeDirect = s.calls().find(call => call.argv.includes('mesh') && call.argv.includes('complete') && !call.argv.includes('--dry-run'))
  assert.ok(completeDirect.argv.includes(SEGMENT_TASK)); assert.ok(completeDirect.argv.includes('--completion-mode')); assert.ok(completeDirect.argv.includes('quick_cap'))
  const withComplete = s.usage(); const completed = withComplete.find(item => item.task_id === COMPLETE_TASK)
  completed.status = 'success'; completed.progress = 100; s.setUsage(withComplete)
  assert.equal(s.run(['status', COMPLETE_TASK]).json.synced[0].status, 'succeeded')
  const completeDownload = s.run(['download', COMPLETE_TASK])
  assert.equal(completeDownload.code, 0, completeDownload.stdout); assert.match(completeDownload.json.primaryPath, /model\.glb$/); assert.equal(completeDownload.json.modelPath, completeDownload.json.primaryPath)
})

test('smartsegment uses the official documented price without a dry-run, submits once, and downloads GLB plus mask and part diagnostics', () => {
  const s = sandbox()
  seedSucceededSource(s)
  const usageBefore = s.usage().length
  const callsBefore = s.calls().length
  const quoted = s.run(['quote', '--operation', 'smartsegment', '--source-task', TASK, '--params', '{"granularity":"fine","hint":"separate head, body and legs"}', '--name', 'dog smart parts'])
  assert.equal(quoted.code, 0, quoted.stdout)
  const newCalls = s.calls().slice(callsBefore)
  assert.ok(!newCalls.some(call => call.argv.includes('smartsegment')), 'quoting smartsegment must never call the expensive command')
  assert.ok(!newCalls.some(call => call.argv.includes('--dry-run')), 'smartsegment has no dry-run and must not pretend to run one')
  assert.equal(s.usage().length, usageBefore, 'smartsegment quote must not submit')
  const q = quoted.json.quote
  assert.equal(q.operation, 'smartsegment'); assert.equal(q.operationLabel, '智能分割')
  assert.equal(q.costKind, 'estimated'); assert.equal(q.estimatedCredits, 55); assert.equal(q.costSource, 'official-docs')
  assert.equal(q.taskType, 'smartsegment_model'); assert.equal(q.endpoint, '/v3/mesh/smartsegment')
  assert.deepEqual(q.operationParams, { segType: 'model', granularity: 'fine', hint: 'separate head, body and legs' })
  assert.match(q.pricing, /official.*documentation|documented list price/i)
  assert.equal(q.planSummary.dryRun, false)
  assert.ok(q.advisories.some(item => item.startsWith('SMARTSEGMENT_NO_DRY_RUN')))
  assert.ok(q.advisories.some(item => item.startsWith('COST_FROM_OFFICIAL_DOCS')))
  const tooLongHint = s.run(['quote', '--operation', 'smartsegment', '--source-task', TASK, '--params', JSON.stringify({ hint: 'x'.repeat(1025) })])
  assert.equal(tooLongHint.code, 2); assert.equal(tooLongHint.json.error.code, 'INVALID_INPUT')
  const imageMode = s.run(['quote', '--operation', 'smartsegment', '--source-task', TASK, '--params', '{"segType":"image"}'])
  assert.equal(imageMode.code, 2); assert.equal(imageMode.json.error.code, 'INVALID_INPUT')

  const submitted = s.run(['submit', q.quoteId, '--approve', q.quoteId])
  assert.equal(submitted.code, 0, submitted.stdout); assert.equal(submitted.json.taskId, SMARTSEGMENT_TASK)
  const direct = s.calls().find(call => call.argv.includes('mesh') && call.argv.includes('smartsegment') && !call.argv.includes('--dry-run'))
  assert.ok(direct.argv.includes('--seg-type')); assert.ok(direct.argv.includes('model')); assert.ok(direct.argv.includes('--granularity')); assert.ok(direct.argv.includes('fine')); assert.ok(direct.argv.includes('--hint')); assert.ok(direct.argv.includes('separate head, body and legs'))
  assert.equal(s.calls().filter(call => call.argv.includes('smartsegment') && call.argv.includes('--dry-run')).length, 0)
  const items = s.usage(); const smart = items.find(item => item.task_id === SMARTSEGMENT_TASK)
  assert.equal(smart.type, 'smartsegment_model'); assert.equal(smart.credits_consumed, 55); assert.equal(smart.output.prompt, 'head, body, legs')
  smart.status = 'success'; smart.progress = 100; s.setUsage(items)
  const synced = s.run(['status', SMARTSEGMENT_TASK])
  assert.equal(synced.code, 0, synced.stdout); assert.equal(synced.json.synced[0].status, 'succeeded')
  assert.deepEqual(synced.json.synced[0].diagnostics, { parts: ['head', 'body', 'legs'], innerSegTaskId: '99999999-9999-4999-8999-999999999999', innerModelTaskId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' })
  const download = s.run(['download', SMARTSEGMENT_TASK])
  assert.equal(download.code, 0, download.stdout)
  assert.match(download.json.primaryPath, /seg_model\.glb$/); assert.equal(download.json.modelPath, download.json.primaryPath)
  assert.match(download.json.previewPath, /mask\.png$/); assert.ok(download.json.files.some(item => item.name === 'mask.png'))
  assert.equal(s.run(['show', SMARTSEGMENT_TASK]).json.task.actualCredits, 55)
})
