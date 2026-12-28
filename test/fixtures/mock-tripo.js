#!/usr/bin/env node
/*
 * @gongch/Tripo3D Creator — original project: https://github.com/gongchunhui2018/dsh-tripo3d-creator
 * Copyright (C) 2026 Gongch
 * SPDX-License-Identifier: AGPL-3.0-only
 */
// Deterministic fake tripo-cli for unit/integration tests. It never uses the network or real credits.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs'
import { basename, join } from 'node:path'

const argv = process.argv.slice(2)
const dir = process.env.MOCK_DIR
if (!dir) throw new Error('MOCK_DIR is required')
mkdirSync(dir, { recursive: true })
appendFileSync(join(dir, 'calls.jsonl'), `${JSON.stringify({ argv, clientApp: process.env.TRIPO_CLIENT_APP, channel: process.env.TRIPO_DISTRIBUTION_CHANNEL })}\n`)

const emit = (value) => process.stdout.write(`${JSON.stringify(value)}\n`)
const readJson = (file, fallback) => { try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return fallback } }
const usageFile = process.env.MOCK_USAGE_FILE || join(dir, 'usage.json')
const getUsage = () => readJson(usageFile, [])
const setUsage = items => writeFileSync(usageFile, JSON.stringify(items, null, 2))
const increment = name => { const file = join(dir, `${name}.count`); const n = Number(existsSync(file) ? readFileSync(file, 'utf8') : 0) + 1; writeFileSync(file, String(n)); return n }
const OPERATIONS = {
  texture: { type: 'texture_model', endpoint: '/v3/models/texture' },
  convert: { type: 'convert_model', endpoint: '/v3/models/convert' },
  decimate: { type: 'highpoly_to_lowpoly', endpoint: '/v3/mesh/decimate' },
  uv: { type: 'mesh_uv', endpoint: '/v3/mesh/uv' },
  'rig-check': { type: 'animate_prerigcheck', endpoint: '/v3/animations/rig-check' },
  rig: { type: 'animate_rig', endpoint: '/v3/animations/rig' },
  retarget: { type: 'animate_retarget', endpoint: '/v3/animations/retarget' },
  segment: { type: 'mesh_segmentation', endpoint: '/v3/mesh/segment' },
  complete: { type: 'mesh_completion', endpoint: '/v3/mesh/complete' },
  smartsegment: { type: 'smartsegment_model', endpoint: '/v3/mesh/smartsegment' },
}
const OPERATION_TASK_IDS = {
  'rig-check': '33333333-3333-4333-8333-333333333333',
  rig: '44444444-4444-4444-8444-444444444444',
  retarget: '55555555-5555-4555-8555-555555555555',
  segment: '66666666-6666-4666-8666-666666666666',
  complete: '77777777-7777-4777-8777-777777777777',
  smartsegment: '88888888-8888-4888-8888-888888888888',
}
function operationPlan(operation, sourcePath, args) {
  const payload = { input: `<upload:${basename(sourcePath || 'model.glb')}>` }
  let deliverables = []
  if (operation === 'texture') {
    const qualityIndex = args.indexOf('--texture-quality')
    payload.texture_quality = qualityIndex >= 0 ? args[qualityIndex + 1] : 'standard'
    payload.pbr = args.includes('pbr=true')
  } else if (operation === 'convert') {
    const formatIndex = args.indexOf('--format')
    const format = String(formatIndex >= 0 ? args[formatIndex + 1] : 'glb').toUpperCase()
    payload.format = format
    deliverables = [format]
  } else if (operation === 'decimate') {
    const limitIndex = args.indexOf('--face-limit')
    if (limitIndex >= 0) payload.face_limit = Number(args[limitIndex + 1])
    payload.quad = args.includes('--quad')
    payload.bake = !args.includes('--no-bake')
  } else if (operation === 'uv') {
    payload.bake = !args.includes('--no-bake')
  } else if (operation === 'rig') {
    const flag = name => {
      const inline = args.find(item => String(item).startsWith(`${name}=`))
      if (inline) return String(inline).slice(name.length + 1)
      const index = args.indexOf(`--${name}`)
      return index >= 0 ? args[index + 1] : undefined
    }
    payload.model = flag('model') || 'v3.0-20260909'
    if (flag('rig_type')) payload.rig_type = flag('rig_type')
    if (flag('spec')) payload.spec = flag('spec')
    payload.out_format = flag('out_format') || flag('out-format') || 'glb'
    deliverables = [String(payload.out_format).toUpperCase()]
  } else if (operation === 'retarget') {
    const animation = args.find(item => String(item).startsWith('preset:')) || 'preset:walk'
    payload.animation = animation
    payload.out_format = 'glb'
    deliverables = ['GLB']
  } else if (operation === 'segment') {
    const inline = name => String(args.find(item => String(item).startsWith(`${name}=`)) ?? '').split('=')[1]
    if (inline('model')) payload.model = inline('model')
    payload.segmentation_granularity = inline('segmentation_granularity') || 'balanced'
    payload.split_by_connectivity = inline('split_by_connectivity') !== 'false'
  } else if (operation === 'complete') {
    const inline = name => String(args.find(item => String(item).startsWith(`${name}=`)) ?? '').split('=')[1]
    payload.completion_mode = inline('completion_mode') || 'ai_completion'
  }
  return { payload, deliverables }
}

let index = 0
while (argv[index]?.startsWith('--')) {
  if (argv[index] === '--profile') index += 2
  else index += 1
}
const command = argv[index]
const rest = argv.slice(index + 1)
const balance = Number(process.env.MOCK_BALANCE ?? 600)
const loginApproved = existsSync(join(dir, 'login-approved'))
const authMode = process.env.MOCK_AUTH || 'ok'
const isLoggedIn = authMode === 'ok' || loginApproved

if (command === 'whoami' && !isLoggedIn) {
  if (authMode === 'invalid') emit({ error: 'Authentication failed: invalid key or wrong region (Invalid API key)', exit_code: 3, api_code: 2, http_status: 401, suggestion: 'Check if your credentials is valid' })
  else emit({ error: 'no API key configured', exit_code: 3, suggestion: 'run "tripo login" to configure an API key' })
  process.exit(3)
}
if (command === 'login') {
  const regionIndex = rest.indexOf('--region')
  const region = regionIndex >= 0 && (rest[regionIndex + 1] === 'cn' || rest[regionIndex + 1] === 'ov') ? rest[regionIndex + 1] : 'cn'
  if (isLoggedIn) {
    emit({ status: 'logged_in', profile: 'default', region, key: 'tsk_test…MOCK', balance })
    process.exit(0)
  }
  emit({
    status: 'pending', profile: 'default', region, user_code: `MOCK-${region.toUpperCase()}`,
    verification_url: `https://developers.example.invalid/zh/cli-auth?code=MOCK-${region.toUpperCase()}`,
    expires_in: 900, next: `tripo login --region ${region} --no-wait`,
  })
  process.exit(0)
}
if (command === 'whoami') {
  emit({ key: 'tsk_test…MOCK', source: process.env.MOCK_SOURCE || 'profile:default', profile: process.env.MOCK_PROFILE || 'default', region: 'cn', api_base_url: 'https://openapi.example.invalid', balance: Number(process.env.MOCK_WHOAMI_BALANCE ?? balance), frozen: 0, profiles: [{ name: 'default', region: 'cn', active: true }] })
  process.exit(0)
}
if (command === 'balance') {
  emit({ balance: Number(process.env.MOCK_BALANCE ?? 600), currency: 'CNY', frozen: Number(process.env.MOCK_FROZEN ?? 0), balance_amount: '42.00', frozen_amount: '0.00' })
  process.exit(0)
}
if (command === 'usage') {
  emit(getUsage())
  process.exit(0)
}
if (command === 'make') {
  const delim = rest.indexOf('--')
  const inputs = delim >= 0 ? rest.slice(delim + 1) : []
  const dryRun = rest.includes('--dry-run')
  const imageInputs = inputs.filter(item => /\.(jpe?g|png|webp)$/i.test(item))
  const inputKind = imageInputs.length === 0 ? 'text' : imageInputs.length === 1 ? 'image' : 'multiview'
  const taskType = inputKind === 'text' ? 'text_to_model' : inputKind === 'image' ? 'image_to_model' : 'multiview_to_model'
  const modelIndex = rest.indexOf('--model')
  const model = modelIndex >= 0 ? rest[modelIndex + 1] : 'P2-20260801'
  if (dryRun) {
    if (process.env.MOCK_INVALID === '1') {
      emit({ dry_run: true, valid: false, steps: [], warnings: [], errors: ['mock invalid request'], generation_credits_estimate: null })
      process.exit(2)
    }
    const thenIndex = rest.indexOf('--then')
    if (thenIndex >= 0) {
      const chain = String(rest[thenIndex + 1] || '')
      const operation = chain.split(/[:,]/)[0].trim()
      const spec = OPERATIONS[operation]
      if (!spec) { emit({ dry_run: true, valid: false, steps: [], warnings: [], errors: [`mock unsupported operation: ${operation}`], generation_credits_estimate: null }); process.exit(2) }
      const sourcePath = rest.find((item, i) => i !== thenIndex && i !== thenIndex + 1 && !item.startsWith('-') && rest[i - 1] !== '--then')
      const primary = chain.includes(':') ? chain.slice(chain.indexOf(':') + 1).split(',')[0] : null
      const suffix = chain.includes(':') ? chain.split(',').slice(1) : chain.split(',')
      const primaryFlag = operation === 'texture' ? '--texture-quality' : operation === 'convert' ? '--format' : operation === 'decimate' ? '--face-limit' : null
      const args = primary === null ? suffix : [...(primaryFlag ? [primaryFlag, primary] : [primary]), ...suffix]
      const plan = operationPlan(operation, sourcePath, args)
      emit({
        dry_run: true, valid: true, input: sourcePath, candidates: 1,
        steps: [{ name: 'import', endpoint: '/v3/models/import', task_type: 'import_model', payload: { input: `<upload:${basename(sourcePath || '')}>` } },
          { name: operation, endpoint: spec.endpoint, task_type: spec.type, payload: plan.payload }],
        warnings: [], errors: [], deliverables: plan.deliverables, pending_uploads: [sourcePath],
        generation_credits_estimate: null,
        cost_notes: ['cost not estimated (not zero credits); notes below are cost impacts only'],
      })
      process.exit(0)
    }
    const payload = { model, texture: !rest.includes('texture=false'), pbr: false }
    if (inputKind === 'text') payload.prompt = inputs[0]
    else if (inputKind === 'image') payload.input = `<upload:${basename(inputs[0])}>`
    else payload.inputs = inputs.map(file => ({ [basename(file).toLowerCase().replace(/[^a-z].*$/, '')]: `<upload:${basename(file)}>` }))
    emit({
      dry_run: true, valid: true, model, steps: [{ name: inputKind === 'text' ? 'text-to-model' : inputKind === 'image' ? 'image-to-model' : 'multiview-to-model', endpoint: `/v3/generation/${taskType.replaceAll('_', '-')}`, payload }],
      warnings: [], errors: [], deliverables: ['GLB'], cost_notes: ['mock list price'], generation_credits_estimate: Number(process.env.MOCK_ESTIMATE ?? 30), pending_uploads: imageInputs,
    })
    process.exit(0)
  }
  increment('submit')
  const mode = process.env.MOCK_SUBMIT || 'success'
  const taskId = process.env.MOCK_TASK_ID || '11111111-1111-4111-8111-111111111111'
  const accept = () => {
    if (process.env.MOCK_ACCEPT === '0') return
    const items = getUsage()
    if (!items.some(item => item.task_id === taskId)) items.push({ type: taskType, status: 'running', currency: 'CNY', task_id: taskId, created_at: new Date().toISOString(), credits_consumed: Number(process.env.MOCK_ESTIMATE ?? 30), cost_amount: '2.10' })
    setUsage(items)
  }
  if (mode === 'reject_policy') {
    emit({ error: 'Input violates the content policy; change the input (The input is rejected due to violation of content policy)', exit_code: 5, api_code: 2008, request_id: 'mock-request-policy-2008', http_status: 400, suggestion: 'Please modify your input and retry' })
    process.exit(5)
  }
  if (mode === 'network_uncertain') {
    if (process.env.MOCK_ACCEPT_ON_NETWORK === '1') accept()
    process.stderr.write('network error: socket hang up\n')
    process.exit(7)
  }
  if (mode === 'success_without_id') {
    accept()
    emit({ status: 'queued' })
    process.exit(0)
  }
  if (mode === 'missing_binary') process.exit(127)
  accept()
  emit({ task_id: taskId, type: taskType, status: 'queued' })
  process.exit(0)
}
const operation = command === 'model' && ['texture', 'convert'].includes(rest[0]) ? rest[0]
  : command === 'mesh' && ['decimate', 'uv', 'segment', 'complete', 'smartsegment'].includes(rest[0]) ? rest[0]
  : command === 'anim' && ['check', 'rig', 'retarget'].includes(rest[0]) ? (rest[0] === 'check' ? 'rig-check' : rest[0]) : null
if (operation) {
  const spec = OPERATIONS[operation]
  const sourcePath = rest[1]
  const args = rest.slice(2)
  if (args.includes('--dry-run')) {
    const plan = operationPlan(operation, sourcePath, args)
    emit({
      dry_run: true, valid: true, input: sourcePath,
      steps: [{ name: operation, endpoint: spec.endpoint, task_type: spec.type, payload: { ...plan.payload, input: `<upload:${basename(sourcePath || '')}>` } }],
      warnings: [], errors: [], deliverables: plan.deliverables, pending_uploads: [sourcePath],
      generation_credits_estimate: null,
      cost_notes: ['operation execution cost is not estimated; not estimated does not mean zero credits'],
    })
    process.exit(0)
  }
  if (operation === 'retarget') {
    const sourceTask = getUsage().find(item => item.task_id === sourcePath)
    if (!sourceTask || sourceTask.type !== 'animate_rig') {
      emit({ error: 'retarget requires a successful rig task (animate_rig)', exit_code: 2 })
      process.exit(2)
    }
  }
  if (operation === 'complete') {
    const sourceTask = getUsage().find(item => item.task_id === sourcePath)
    if (!sourceTask || sourceTask.type !== 'mesh_segmentation') {
      emit({ error: 'complete requires a successful segment task (mesh_segmentation)', exit_code: 2 })
      process.exit(2)
    }
  }
  if (operation === 'smartsegment' && !String(sourcePath ?? '').toLowerCase().endsWith('.glb')) {
    emit({ error: 'smartsegment model pipeline requires a GLB input', exit_code: 2 })
    process.exit(2)
  }
  increment('submit')
  const mode = process.env.MOCK_SUBMIT || 'success'
  const taskId = process.env.MOCK_TASK_ID || OPERATION_TASK_IDS[operation] || '22222222-2222-4222-8222-222222222222'
  const credits = operation === 'rig-check' ? 0 : Number(process.env.MOCK_OP_CREDITS ?? (operation === 'smartsegment' ? 55 : 12))
  const formatIndex = args.indexOf('--format')
  const outFormatIndex = args.indexOf('--out-format')
  const format = operation === 'convert'
    ? String(formatIndex >= 0 ? args[formatIndex + 1] : 'glb').toLowerCase()
    : ['rig', 'retarget'].includes(operation)
      ? String(outFormatIndex >= 0 ? args[outFormatIndex + 1] : 'glb').toLowerCase()
      : null
  const riggable = process.env.MOCK_RIGGABLE !== 'false'
  const rigType = process.env.MOCK_RIG_TYPE || 'biped'
  const smartOutput = operation === 'smartsegment'
    ? {
        prompt: process.env.MOCK_SEG_PARTS || 'head, body, legs',
        mask_url: 'https://mock.invalid/mask.png',
        seg_model_url: 'https://mock.invalid/seg_model.glb',
        seg_task_id: '99999999-9999-4999-8999-999999999999',
        model_task_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      }
    : null
  const accept = () => {
    if (process.env.MOCK_ACCEPT === '0') return
    const items = getUsage()
    if (!items.some(item => item.task_id === taskId)) {
      items.push({
        type: spec.type, status: 'running', currency: 'CNY', task_id: taskId, created_at: new Date().toISOString(),
        credits_consumed: credits, operation, ...(format ? { format } : {}),
        ...(operation === 'rig-check' ? { output: { riggable, rig_type: rigType } } : {}),
        ...(smartOutput ? { output: smartOutput } : {}),
      })
    }
    setUsage(items)
  }
  if (mode === 'reject_policy') {
    emit({ error: 'Input violates the content policy; change the input (The input is rejected due to violation of content policy)', exit_code: 5, api_code: 2008, request_id: 'mock-request-policy-2008', http_status: 400, suggestion: 'Please modify your input and retry' })
    process.exit(5)
  }
  if (mode === 'network_uncertain') {
    if (process.env.MOCK_ACCEPT_ON_NETWORK === '1') accept()
    process.stderr.write('network error: socket hang up\n')
    process.exit(7)
  }
  if (mode === 'success_without_id') {
    accept()
    emit({ status: 'queued' })
    process.exit(0)
  }
  if (mode === 'missing_binary') process.exit(127)
  accept()
  emit({ task_id: taskId, type: spec.type, status: 'queued' })
  process.exit(0)
}
if (command === 'task' && rest[0] === 'get') {
  const id = rest[1]
  const item = getUsage().find(entry => entry.task_id === id)
  if (!item) { emit({ error: 'task not found', exit_code: 8, http_status: 404 }); process.exit(8) }
  const detail = { task_id: item.task_id, type: item.type, status: item.status, progress: item.progress ?? (item.status === 'success' ? 100 : 42), credits_consumed: item.credits_consumed, created_at: item.created_at, completed_at: item.status === 'success' ? new Date().toISOString() : undefined, ...(item.output ? { output: item.output } : {}) }
  if (rest.includes('--download') && item.status === 'success') {
    const outIndex = rest.indexOf('--out')
    const out = outIndex >= 0 ? rest[outIndex + 1] : join(dir, 'download')
    mkdirSync(out, { recursive: true })
    const format = String(item.format || 'glb').toLowerCase()
    const nonGlbOutput = ['convert_model', 'animate_rig', 'animate_retarget'].includes(item.type) && format !== 'glb'
    if (String(item.type).startsWith('smartsegment_')) {
      writeFileSync(join(out, 'seg_model.glb'), Buffer.concat([Buffer.from('glTF'), Buffer.alloc(28)]))
      writeFileSync(join(out, 'mask.png'), Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(24)]))
      detail.files = ['seg_model.glb', 'mask.png']
    } else if (nonGlbOutput) {
      writeFileSync(join(out, `model.${format}`), Buffer.from(`MOCK ${format.toUpperCase()} OUTPUT\n`))
      detail.files = [`model.${format}`]
    } else {
      writeFileSync(join(out, 'model.glb'), Buffer.concat([Buffer.from('glTF'), Buffer.alloc(28)]))
      const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(16)])
      writeFileSync(join(out, 'preview.png'), webp)
      writeFileSync(join(out, 'rendered_image.webp'), webp)
      writeFileSync(join(out, 'generated_image.jpeg'), Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(16)]))
      detail.files = ['model.glb', 'rendered_image.webp', 'generated_image.jpeg', 'preview.png']
    }
    detail.output_dir = out
  }
  emit(detail)
  process.exit(0)
}
process.stderr.write(`mock tripo: unsupported command ${argv.join(' ')}\n`)
process.exit(2)
