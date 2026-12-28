/*
 * @gongch/Tripo3D Creator — original project: https://github.com/gongchunhui2018/dsh-tripo3d-creator
 * Copyright (C) 2026 Gongch
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import { EXIT } from './constants.js'
import { WorkbenchError } from './errors.js'

export const PROCESS_OPERATIONS = Object.freeze(['texture', 'convert', 'decimate', 'uv', 'rig-check', 'rig', 'retarget', 'segment', 'complete', 'smartsegment'])
export const DIAGNOSTIC_OPERATIONS = Object.freeze(['rig-check'])
export const TASK_INPUT_OPERATIONS = Object.freeze(['retarget', 'complete'])
export const REQUIRED_SOURCE_TASK_TYPES = Object.freeze({ retarget: 'animate_rig', complete: 'mesh_segmentation' })
export const OPERATIONS_WITHOUT_DRY_RUN = Object.freeze(['smartsegment'])
export const SMARTSEGMENT_CREDITS = Object.freeze({ model: 55, image: 85 })
export const OPERATION_LABELS = Object.freeze({
  generate: '生成 3D',
  texture: '重新贴图',
  convert: '转换格式',
  decimate: '减面',
  uv: '重新展开 UV',
  'rig-check': '绑定检测',
  rig: '绑定骨骼',
  retarget: '应用预设动画',
  segment: '分割模型',
  complete: '补洞',
  smartsegment: '智能分割',
})

const TEXTURE_QUALITIES = ['fast', 'standard', 'detailed', 'extreme']
const TEXTURE_ALIGNMENTS = ['original_image', 'geometry']
const CONVERT_FORMATS = ['GLTF', 'USDZ', 'FBX', 'OBJ', 'STL', '3MF']
const TEXTURE_FORMATS = ['JPEG', 'PNG', 'WEBP', 'BMP', 'TIFF', 'TARGA', 'HDR', 'DPX', 'OPEN_EXR']
const FBX_PRESETS = ['blender', '3dsmax', 'mixamo']
const ORIENTATIONS = ['+x', '-x', '+y', '-y']
const DECIMATE_MODELS = ['v3.0', 'v2.0', 'v1.0']
const RIG_TYPES = ['biped', 'quadruped', 'hexapod', 'octopod', 'avian', 'serpentine', 'aquatic', 'others']
const ANIMAL_RIG_TYPES = new Set(['quadruped', 'hexapod', 'octopod', 'avian', 'serpentine', 'aquatic'])
const RIG_SPECS = ['tripo', 'mixamo', 'actorcore', 'unity', 'unreal', 'vrm']
const RIG_SPECS_V3_ONLY = ['actorcore', 'unity', 'unreal', 'vrm']
const OUTPUT_FORMATS = ['glb', 'fbx']
const RIG_MODEL_WIRE = Object.freeze({
  'v3.0': 'v3.0-20260909', 'v3.0-20260909': 'v3.0-20260909', 'rig-v3.0': 'v3.0-20260909',
  'v2.5': 'v2.5-20260210', 'v2.5-20260210': 'v2.5-20260210', 'rig-v2.5': 'v2.5-20260210', 'rig-v2.0': 'v2.5-20260210',
  'v1.0': 'v1.0-20240301', 'v1.0-20240301': 'v1.0-20240301', 'rig-v1.0': 'v1.0-20240301',
})
const ANIMATION_RE = /^preset:[a-z0-9_]+(?::[a-z0-9_]+)*$/i
const SEGMENT_GRANULARITIES = ['simple', 'balanced', 'detailed']
const COMPLETION_MODES = ['ai_completion', 'quick_cap']
const SMARTSEGMENT_GRANULARITIES = ['coarse', 'medium', 'fine']

export function isDiagnosticOperation(operation) { return DIAGNOSTIC_OPERATIONS.includes(operation) }
export function isTaskInputOperation(operation) { return TASK_INPUT_OPERATIONS.includes(operation) }
export function isKnownFreeOperation(operation) { return operation === 'rig-check' }
export function hasOperationDryRun(operation) { return !OPERATIONS_WITHOUT_DRY_RUN.includes(operation) }

function invalid(message) {
  throw new WorkbenchError('INVALID_INPUT', message, {}, EXIT.USAGE)
}

function checkKeys(operation, raw, allowed) {
  if (raw === undefined || raw === null) return {}
  if (typeof raw !== 'object' || Array.isArray(raw)) invalid(`${operation} params must be an object.`)
  const unknown = Object.keys(raw).filter(key => !allowed.includes(key))
  if (unknown.length) invalid(`Unknown ${operation} parameter${unknown.length > 1 ? 's' : ''}: ${unknown.join(', ')}.`)
  return raw
}

function boolParam(raw, key, fallback) {
  if (raw[key] === undefined) return fallback
  if (typeof raw[key] !== 'boolean') invalid(`${key} must be a boolean.`)
  return raw[key]
}

function integerParam(raw, key) {
  if (raw[key] === undefined || raw[key] === null) return undefined
  if (!Number.isSafeInteger(raw[key])) invalid(`${key} must be an integer.`)
  return raw[key]
}

function numberParam(raw, key) {
  if (raw[key] === undefined || raw[key] === null) return undefined
  if (typeof raw[key] !== 'number' || !Number.isFinite(raw[key])) invalid(`${key} must be a finite number.`)
  return raw[key]
}

function stringParam(raw, key) {
  if (raw[key] === undefined || raw[key] === null) return undefined
  if (typeof raw[key] !== 'string' || !raw[key].trim()) invalid(`${key} must be a non-empty string.`)
  return raw[key].trim()
}

function enumParam(raw, key, allowed, { uppercase = false } = {}) {
  const value = stringParam(raw, key)
  if (value === undefined) return undefined
  const normalized = uppercase ? value.toUpperCase() : value
  if (!allowed.includes(normalized)) invalid(`${key} must be one of: ${allowed.join(', ')}.`)
  return normalized
}

/**
 * Canonical parameters stored on a quote. Unknown keys fail closed so a typo
 * can never silently change the planned paid operation.
 */
export function normalizeOperationParams(operation, rawParams) {
  if (operation === 'texture') {
    const raw = checkKeys(operation, rawParams, ['textureQuality', 'textureAlignment', 'texturePrompt', 'textureModel', 'pbr'])
    const params = {
      textureQuality: enumParam(raw, 'textureQuality', TEXTURE_QUALITIES) ?? 'standard',
      pbr: boolParam(raw, 'pbr', false),
    }
    const alignment = enumParam(raw, 'textureAlignment', TEXTURE_ALIGNMENTS)
    if (alignment !== undefined) params.textureAlignment = alignment
    const prompt = stringParam(raw, 'texturePrompt')
    if (prompt !== undefined) params.texturePrompt = prompt
    const model = stringParam(raw, 'textureModel')
    if (model !== undefined) params.textureModel = model
    return params
  }
  if (operation === 'convert') {
    const raw = checkKeys(operation, rawParams, [
      'format', 'faceLimit', 'textureSize', 'textureFormat', 'quad', 'flattenBottom',
      'fbxPreset', 'exportOrientation', 'scaleFactor', 'pivotToCenterBottom', 'exportVertexColors',
    ])
    const format = enumParam(raw, 'format', CONVERT_FORMATS, { uppercase: true })
    if (!format) invalid('convert params.format is required (GLTF, USDZ, FBX, OBJ, STL or 3MF).')
    const params = { format }
    const faceLimit = integerParam(raw, 'faceLimit')
    if (faceLimit !== undefined) params.faceLimit = faceLimit
    const textureSize = integerParam(raw, 'textureSize')
    if (textureSize !== undefined) params.textureSize = textureSize
    const textureFormat = enumParam(raw, 'textureFormat', TEXTURE_FORMATS, { uppercase: true })
    if (textureFormat !== undefined) params.textureFormat = textureFormat
    const fbxPreset = enumParam(raw, 'fbxPreset', FBX_PRESETS)
    if (fbxPreset !== undefined) params.fbxPreset = fbxPreset
    const exportOrientation = enumParam(raw, 'exportOrientation', ORIENTATIONS)
    if (exportOrientation !== undefined) params.exportOrientation = exportOrientation
    const scaleFactor = numberParam(raw, 'scaleFactor')
    if (scaleFactor !== undefined) params.scaleFactor = scaleFactor
    for (const key of ['quad', 'flattenBottom', 'pivotToCenterBottom', 'exportVertexColors']) {
      if (raw[key] !== undefined) params[key] = boolParam(raw, key, false)
    }
    return params
  }
  if (operation === 'decimate') {
    const raw = checkKeys(operation, rawParams, ['faceLimit', 'model', 'quad', 'bake', 'smartUv'])
    const smartUv = boolParam(raw, 'smartUv', false)
    const model = enumParam(raw, 'model', DECIMATE_MODELS) ?? (smartUv ? 'v3.0' : 'v2.0')
    if (smartUv && model !== 'v3.0') invalid('decimate params.smartUv requires model "v3.0".')
    const params = { model, quad: boolParam(raw, 'quad', false), bake: boolParam(raw, 'bake', true), smartUv }
    const faceLimit = integerParam(raw, 'faceLimit')
    if (faceLimit !== undefined) params.faceLimit = faceLimit
    return params
  }
  if (operation === 'uv') {
    const raw = checkKeys(operation, rawParams, ['bake', 'exportOrientation'])
    const params = { bake: boolParam(raw, 'bake', true) }
    const exportOrientation = enumParam(raw, 'exportOrientation', ORIENTATIONS)
    if (exportOrientation !== undefined) params.exportOrientation = exportOrientation
    return params
  }
  if (operation === 'rig-check') {
    checkKeys(operation, rawParams, [])
    return {}
  }
  if (operation === 'rig') {
    const raw = checkKeys(operation, rawParams, ['rigType', 'model', 'spec', 'outFormat'])
    const rigType = enumParam(raw, 'rigType', RIG_TYPES)
    if (!rigType) invalid(`rig params.rigType is required (${RIG_TYPES.join(', ')}). Run rig-check first to get the recommended body type.`)
    const requestedModel = enumParam(raw, 'model', Object.keys(RIG_MODEL_WIRE))
    const model = requestedModel !== undefined
      ? RIG_MODEL_WIRE[requestedModel]
      : (ANIMAL_RIG_TYPES.has(rigType) ? RIG_MODEL_WIRE['v2.5'] : RIG_MODEL_WIRE['v3.0'])
    if (rigType === 'others' && model !== RIG_MODEL_WIRE['v3.0']) invalid('rig params.rigType "others" requires the v3.0 rig model.')
    if (rigType !== 'biped' && model === RIG_MODEL_WIRE['v1.0']) invalid('The v1.0 rig model supports biped models only.')
    const spec = enumParam(raw, 'spec', RIG_SPECS)
    if (spec !== undefined && rigType !== 'biped') invalid('rig params.spec is supported for biped models only.')
    if (spec !== undefined && RIG_SPECS_V3_ONLY.includes(spec) && model !== RIG_MODEL_WIRE['v3.0']) invalid(`rig params.spec "${spec}" requires the v3.0 rig model.`)
    const params = { rigType, model, outFormat: enumParam(raw, 'outFormat', OUTPUT_FORMATS) ?? 'glb' }
    if (spec !== undefined) params.spec = spec
    return params
  }
  if (operation === 'retarget') {
    const raw = checkKeys(operation, rawParams, ['animations', 'animation', 'outFormat', 'animateInPlace'])
    if (raw.animations !== undefined && raw.animation !== undefined) invalid('Use retarget params.animations, not both animations and animation.')
    let source = raw.animations !== undefined ? raw.animations : raw.animation !== undefined ? [raw.animation] : []
    if (!Array.isArray(source)) invalid('retarget params.animations must be an array of preset names.')
    source = source.map(item => {
      if (typeof item !== 'string' || !item.trim()) invalid('Each retarget animation must be a non-empty preset name.')
      const animation = item.trim()
      if (!ANIMATION_RE.test(animation)) invalid(`Invalid animation preset: ${animation}. Expected a value such as "preset:walk".`)
      return animation
    })
    if (source.length === 0) invalid('retarget params.animations requires at least one preset animation.')
    if (source.length > 5) invalid('retarget supports at most 5 preset animations per task.')
    if (new Set(source).size !== source.length) invalid('retarget animations must be unique; duplicates would be billed again.')
    return {
      animations: source,
      outFormat: enumParam(raw, 'outFormat', OUTPUT_FORMATS) ?? 'glb',
      animateInPlace: boolParam(raw, 'animateInPlace', false),
    }
  }
  if (operation === 'segment') {
    const raw = checkKeys(operation, rawParams, ['granularity', 'splitByConnectivity'])
    return {
      granularity: enumParam(raw, 'granularity', SEGMENT_GRANULARITIES) ?? 'balanced',
      splitByConnectivity: boolParam(raw, 'splitByConnectivity', true),
    }
  }
  if (operation === 'complete') {
    const raw = checkKeys(operation, rawParams, ['completionMode'])
    return { completionMode: enumParam(raw, 'completionMode', COMPLETION_MODES) ?? 'ai_completion' }
  }
  if (operation === 'smartsegment') {
    const raw = checkKeys(operation, rawParams, ['segType', 'granularity', 'hint'])
    const segType = enumParam(raw, 'segType', ['model']) ?? 'model'
    const params = {
      segType,
      granularity: enumParam(raw, 'granularity', SMARTSEGMENT_GRANULARITIES) ?? 'medium',
    }
    const hint = stringParam(raw, 'hint')
    if (hint !== undefined) {
      if (hint.length > 1024) invalid('smartsegment params.hint must be at most 1024 characters.')
      params.hint = hint
    }
    return params
  }
  return null
}

export function buildOperationThenStep(operation, params) {
  if (operation === 'convert') {
    const extra = []
    if (params.faceLimit !== undefined) extra.push(`face_limit=${params.faceLimit}`)
    if (params.textureSize !== undefined) extra.push(`texture_size=${params.textureSize}`)
    if (params.textureFormat !== undefined) extra.push(`texture_format=${params.textureFormat}`)
    if (params.quad === true) extra.push('quad=true')
    if (params.flattenBottom === true) extra.push('flatten_bottom=true')
    if (params.fbxPreset !== undefined) extra.push(`fbx_preset=${params.fbxPreset}`)
    if (params.exportOrientation !== undefined) extra.push(`export_orientation=${params.exportOrientation}`)
    if (params.scaleFactor !== undefined) extra.push(`scale_factor=${params.scaleFactor}`)
    if (params.pivotToCenterBottom === true) extra.push('pivot_to_center_bottom=true')
    if (params.exportVertexColors === true) extra.push('export_vertex_colors=true')
    return `convert:${params.format.toLowerCase()}${extra.length ? `,${extra.join(',')}` : ''}`
  }
  if (operation === 'decimate') {
    const extra = []
    if (params.model !== undefined) extra.push(`model=${params.model}`)
    if (params.quad === true) extra.push('quad=true')
    if (params.bake === false) extra.push('bake=false')
    if (params.smartUv === true) extra.push('smart_uv=true')
    return `decimate${params.faceLimit !== undefined ? `:${params.faceLimit}` : ''}${extra.length ? `,${extra.join(',')}` : ''}`
  }
  if (operation === 'uv') {
    const extra = []
    if (params.bake === false) extra.push('bake=false')
    if (params.exportOrientation !== undefined) extra.push(`export_orientation=${params.exportOrientation}`)
    return `uv${extra.length ? `,${extra.join(',')}` : ''}`
  }
  if (operation === 'rig-check') return 'rig-check'
  if (operation === 'rig') {
    const extra = [`model=${params.model}`, `rig_type=${params.rigType}`]
    if (params.spec !== undefined) extra.push(`spec=${params.spec}`)
    extra.push(`out_format=${params.outFormat}`)
    return `rig:${extra.join(',')}`
  }
  if (operation === 'retarget') {
    if (!params.animations?.length) invalid('retarget requires at least one preset animation.')
    return `retarget:${params.animations[0]}`
  }
  if (operation === 'segment') {
    return `segment:model=v2.0-20260430,segmentation_granularity=${params.granularity},split_by_connectivity=${params.splitByConnectivity}`
  }
  if (operation === 'complete') return `complete:completion_mode=${params.completionMode}`
  return null
}

function textureArgs(sourcePath, params, name, { dryRun }) {
  const args = ['model', 'texture', sourcePath, '--texture-quality', params.textureQuality]
  if (params.textureModel !== undefined) args.push('--model', params.textureModel)
  if (params.textureAlignment !== undefined) args.push('--texture-alignment', params.textureAlignment)
  args.push('-p', `pbr=${params.pbr === true}`)
  if (params.texturePrompt !== undefined) args.push('-p', `texture_prompt=${JSON.stringify({ text: params.texturePrompt })}`)
  args.push('--name', name)
  if (dryRun) args.push('--dry-run')
  else args.push('--no-wait', '--yes', '--no-open')
  return args
}

export function buildOperationPlanArgs(operation, sourcePath, params, name) {
  if (!hasOperationDryRun(operation)) invalid(`${operation} has no dry-run; its quote must be validated by the host.`)
  if (operation === 'texture') return textureArgs(sourcePath, params, name, { dryRun: true })
  const step = buildOperationThenStep(operation, params)
  if (!step) invalid(`Unsupported operation: ${operation}`)
  return ['make', sourcePath, '--then', step, '--dry-run', '--name', name]
}

/** Retarget accepts one preset per --then step; validate each quote animation locally. */
export function buildOperationPlanArgsList(operation, sourceInput, params, name) {
  if (!hasOperationDryRun(operation)) return []
  if (operation === 'retarget') {
    return params.animations.map(animation => buildOperationPlanArgs(operation, sourceInput, { ...params, animations: [animation] }, name))
  }
  return [buildOperationPlanArgs(operation, sourceInput, params, name)]
}

export function buildOperationSubmitArgs(operation, sourcePath, params, name) {
  const common = ['--name', name, '--no-wait', '--yes', '--no-open']
  if (operation === 'texture') return textureArgs(sourcePath, params, name, { dryRun: false })
  if (operation === 'convert') {
    const args = ['model', 'convert', sourcePath, '--format', params.format]
    if (params.faceLimit !== undefined) args.push('--face-limit', String(params.faceLimit))
    if (params.textureSize !== undefined) args.push('--texture-size', String(params.textureSize))
    if (params.textureFormat !== undefined) args.push('--texture-format', params.textureFormat)
    if (params.quad === true) args.push('--quad')
    if (params.flattenBottom === true) args.push('--flatten-bottom')
    if (params.fbxPreset !== undefined) args.push('--fbx-preset', params.fbxPreset)
    if (params.exportOrientation !== undefined) args.push('--export-orientation', params.exportOrientation)
    if (params.scaleFactor !== undefined) args.push('--scale-factor', String(params.scaleFactor))
    if (params.pivotToCenterBottom === true) args.push('--pivot-to-center-bottom')
    if (params.exportVertexColors === true) args.push('--export-vertex-colors')
    return args.concat(common)
  }
  if (operation === 'decimate') {
    const args = ['mesh', 'decimate', sourcePath, '--model', params.model]
    if (params.faceLimit !== undefined) args.push('--face-limit', String(params.faceLimit))
    if (params.quad === true) args.push('--quad')
    if (params.smartUv === true) args.push('--smart-uv')
    if (params.bake === false) args.push('--no-bake')
    return args.concat(common)
  }
  if (operation === 'uv') {
    const args = ['mesh', 'uv', sourcePath]
    if (params.bake === false) args.push('--no-bake')
    if (params.exportOrientation !== undefined) args.push('--export-orientation', params.exportOrientation)
    return args.concat(common)
  }
  if (operation === 'rig-check') {
    return ['anim', 'check', sourcePath, ...common]
  }
  if (operation === 'rig') {
    const args = ['anim', 'rig', sourcePath, '--model', params.model, '--rig-type', params.rigType]
    if (params.spec !== undefined) args.push('--spec', params.spec)
    args.push('--out-format', params.outFormat)
    return args.concat(common)
  }
  if (operation === 'retarget') {
    if (!params.animations?.length) invalid('retarget requires at least one preset animation.')
    const args = ['anim', 'retarget', sourcePath, '--animation', ...params.animations]
    args.push('--out-format', params.outFormat)
    if (params.animateInPlace === true) args.push('--animate-in-place')
    return args.concat(common)
  }
  if (operation === 'segment') {
    const args = ['mesh', 'segment', sourcePath, '--model', 'v2.0-20260430']
    args.push('-p', `segmentation_granularity=${params.granularity}`, '-p', `split_by_connectivity=${params.splitByConnectivity}`)
    return args.concat(common)
  }
  if (operation === 'complete') {
    return ['mesh', 'complete', sourcePath, '--completion-mode', params.completionMode, ...common]
  }
  if (operation === 'smartsegment') {
    const args = ['mesh', 'smartsegment', sourcePath, '--seg-type', params.segType, '--granularity', params.granularity]
    if (params.hint !== undefined) args.push('--hint', params.hint)
    return args.concat(common)
  }
  invalid(`Unsupported operation: ${operation}`)
}

/** A compact plain-language summary for tools/prompts (no local paths). */
export function summarizeOperationParams(operation, params) {
  const value = val => {
    if (typeof val === 'boolean') return val ? '开启' : '关闭'
    return String(val)
  }
  const entries = []
  if (operation === 'texture') {
    entries.push(['贴图质量', value(params.textureQuality)])
    entries.push(['PBR', value(params.pbr)])
    if (params.textureAlignment) entries.push(['贴图对齐', value(params.textureAlignment)])
    if (params.texturePrompt) entries.push(['贴图描述', params.texturePrompt])
    if (params.textureModel) entries.push(['贴图模型', value(params.textureModel)])
  } else if (operation === 'convert') {
    entries.push(['格式', params.format])
    if (params.faceLimit !== undefined) entries.push(['面数上限', String(params.faceLimit)])
    if (params.textureSize !== undefined) entries.push(['贴图尺寸', String(params.textureSize)])
    if (params.textureFormat) entries.push(['贴图格式', params.textureFormat])
    if (params.quad !== undefined) entries.push(['四边面', value(params.quad)])
    if (params.flattenBottom !== undefined) entries.push(['底部压平', value(params.flattenBottom)])
    if (params.fbxPreset) entries.push(['FBX 预设', params.fbxPreset])
    if (params.exportOrientation) entries.push(['导出朝向', params.exportOrientation])
    if (params.scaleFactor !== undefined) entries.push(['缩放', String(params.scaleFactor)])
    if (params.pivotToCenterBottom !== undefined) entries.push(['原点底部居中', value(params.pivotToCenterBottom)])
    if (params.exportVertexColors !== undefined) entries.push(['导出顶点色', value(params.exportVertexColors)])
  } else if (operation === 'decimate') {
    entries.push(['目标面数', params.faceLimit === undefined ? '自动' : String(params.faceLimit)])
    entries.push(['处理模型', params.model])
    entries.push(['四边面', value(params.quad)])
    entries.push(['烘焙', value(params.bake)])
    entries.push(['同时展开 UV', value(params.smartUv)])
  } else if (operation === 'uv') {
    entries.push(['烘焙', value(params.bake)])
    if (params.exportOrientation) entries.push(['导出朝向', params.exportOrientation])
  } else if (operation === 'rig-check') {
    entries.push(['检测内容', '模型是否可绑定及推荐体型'])
  } else if (operation === 'rig') {
    entries.push(['绑定体型', params.rigType])
    entries.push(['Rig 模型', params.model])
    if (params.spec) entries.push(['骨架规范', params.spec])
    entries.push(['导出格式', String(params.outFormat).toUpperCase()])
  } else if (operation === 'retarget') {
    entries.push(['动画', (params.animations ?? []).join('、')])
    entries.push(['动画数量', String((params.animations ?? []).length)])
    entries.push(['导出格式', String(params.outFormat).toUpperCase()])
    entries.push(['原地动画', value(params.animateInPlace)])
  } else if (operation === 'segment') {
    entries.push(['分割粒度', params.granularity])
    entries.push(['按连通分量拆分', value(params.splitByConnectivity)])
  } else if (operation === 'complete') {
    entries.push(['补洞模式', params.completionMode === 'quick_cap' ? '快速封口' : 'AI 补全'])
  } else if (operation === 'smartsegment') {
    entries.push(['管线', params.segType])
    entries.push(['分割粒度', params.granularity])
    if (params.hint) entries.push(['提示', params.hint])
  }
  return entries
}
