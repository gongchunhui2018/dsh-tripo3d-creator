/*
 * @gongch/Tripo3D Creator — original project: https://github.com/gongchunhui2018/dsh-tripo3d-creator
 * Copyright (C) 2026 Gongch
 * SPDX-License-Identifier: AGPL-3.0-only
 */
/**
 * DSH Client half for @gongch/Tripo3D Creator.
 *
 * One session-scoped card lives in `conversation.input.dock` (the same
 * always-mounted layer as the task panel above the composer). It owns the
 * whole quote -> approval -> generation -> result state and the one-shot
 * viewer hand-off. Tool rows are deliberately left to DSH: they are process
 * content and are folded when a turn completes.
 */
window.__ModuleLoader__.load({
  id: '@gongch/dsh-tripo3d-creator',
  factory(require) {
    const React = require('react')
    const { useEffect, useRef, useState } = React
    const h = React.createElement
    const ROUTE = 'plugin-tripo-wb/'
    const NS = 'tripo-cli-workbench'
    const VIEWER_TAB_ID = '@gongch/dsh-tripo3d-creator/viewer'
    const VIEWER_TAB_KIND = 'gongch-3d-viewer'
    const MODEL_OPTIONS = [
      { value: 'tripo-v3.1', label: 'v3.1', note: 'H3.1 · 高精度模型，积分更低，适合日常生成与快速迭代。' },
      { value: 'tripo-v3.5', label: 'v3.5', note: 'H3.5 · 最新旗舰，几何与 PBR 细节更精细，适合高精度主资产。' },
      { value: 'tripo-p2', label: 'P2', note: 'P2 · 原生四边面拓扑，面数上限 5 万，适合绑定、动画和实时资产。' },
    ]

    function clientDiag(stage, info) {
      try {
        if (typeof document === 'undefined') return
        if (window.localStorage && window.localStorage.getItem('tripoWbDiag') === '0') return
        void fetch(new URL(`${ROUTE}action`, document.baseURI), {
          method: 'POST', credentials: 'same-origin', keepalive: true, headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ action: 'client-diag', stage, info: { ...info, href: location.pathname } }),
        }).catch(() => {})
      } catch {}
    }
    clientDiag('factory-start', {})
    let DshUI
    try {
      DshUI = require('@deepseek-ai/dsh-client-ui-primitives/client')
    } catch (error) {
      clientDiag('primitives-error', { message: String(error?.message || error) })
      throw error
    }
    const DshButton = DshUI.Button
    const DshSwitch = DshUI.Switch
    const DshSegmentedControl = DshUI.SegmentedControl
    const DshChevronDown = DshUI.IconChevronDownOutlineRegular
    const DshChevronUp = DshUI.IconChevronUpOutlineRegular
    const DshFolderOpenIcon = DshUI.IconFolderOpenOutlineRegular
    const DshRightUpIcon = DshUI.IconRightUpOutlineRegular
    const DshMenu = DshUI.Menu
    // The official credit symbol from Tripo's `--un-icon` SVG data URI.
    const TRIPO_CREDIT_ICON_PATH = 'M12 2C6.477 2 2 6.477 2 12s4.477 10 10 10 10-4.477 10-10S17.523 2 12 2m3.487 9.21L9.198 17.5l1.763-5.136a.275.275 0 00-.26-.364H8.946a.61.61 0 01-.58-.804L9.96 7.127c.125-.374.424-.627.819-.627h2.737c.439 0 .735.45.561.853l-1.049 2.429a.275.275 0 00.253.384h1.774a.612.612 0 01.432 1.044'
    const CreditIcon = ({ size = 30 }) => h('svg', { className: 'twb-credit-icon', width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false' }, h('path', { fill: 'currentColor', d: TRIPO_CREDIT_ICON_PATH }))

    const CSS = `
.twb-dock { --twb-blue:#3478f6; --twb-green:#16a064; --twb-amber:#d97706; --twb-red:#dc3d43; --twb-brand-yellow:#f9cf00;
  box-sizing:border-box; flex:none; overflow:hidden; margin:0 auto;
  width:calc(100% - var(--dsh-composer-side-clearance,0px) - var(--dsh-composer-side-clearance,0px) - var(--dsh-composer-dock-inset,0px) - var(--dsh-composer-dock-inset,0px) - var(--dsh-composer-dock-inset,0px) - var(--dsh-composer-dock-inset,0px));
  max-width:calc(var(--dsh-composer-card-max-width,900px) - var(--dsh-composer-dock-inset,0px) - var(--dsh-composer-dock-inset,0px) - var(--dsh-composer-dock-inset,0px) - var(--dsh-composer-dock-inset,0px));
  border:0; --dsw-elevation-stroke-color:var(--dsw-alias-border-l1); border-radius:var(--dsw-radius-lg);
  background:var(--dsw-specific-menu); backdrop-filter:var(--dsw-menu-backdrop-filter); box-shadow:var(--dsw-elevation-panel);
  color:var(--dsw-alias-label-primary,#1c2430); font:inherit; font-size:13px; line-height:1.5; }
.twb-dock * { box-sizing:border-box; }
.twb-head { display:flex; align-items:center; gap:6px; padding:0 10px 0 14px; min-height:48px; }
.twb-toggle { flex:1 1 auto; min-width:0; display:flex; align-items:center; gap:9px; padding:8px 0; border:0; border-radius:8px; background:transparent; color:inherit; font:inherit; text-align:left; cursor:pointer; }
.twb-toggle:hover .twb-name { color:var(--twb-blue); }
.twb-toggle:focus-visible { outline:2px solid var(--twb-blue); outline-offset:2px; }
.twb-brand-logo { display:block; width:19px; height:19px; flex:0 0 19px; border-radius:5px; }
.twb-brand { flex:0 0 auto; color:var(--dsw-alias-label-secondary,#687385); font-size:11px; font-weight:600; letter-spacing:.02em; }
.twb-name { min-width:0; flex:0 1 auto; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-weight:600; }
.twb-badge { flex:0 0 auto; display:inline-flex; align-items:center; border-radius:999px; padding:1px 8px; font-size:11px; line-height:19px; font-weight:600; white-space:nowrap; color:var(--twb-blue); background:rgba(52,120,246,.10); }
.twb-badge[data-tone="green"] { color:var(--twb-green); background:rgba(22,160,100,.12); }
.twb-badge[data-tone="amber"] { color:var(--twb-amber); background:rgba(217,119,6,.12); }
.twb-badge[data-tone="red"] { color:var(--twb-red); background:rgba(220,61,67,.11); }
.twb-badge[data-tone="muted"] { color:var(--dsw-alias-label-secondary,#687385); background:rgba(120,130,150,.12); }
.twb-count { flex:0 0 auto; margin-left:auto; font-variant-numeric:tabular-nums; font-size:11.5px; color:var(--dsw-alias-label-secondary,#687385); }
.twb-chevron { flex:0 0 auto; display:inline-flex; align-items:center; justify-content:center; width:20px; height:20px; color:var(--dsw-alias-label-secondary,#687385); }
.twb-toggle-static { cursor:default; }
.twb-toggle-static:hover .twb-name { color:inherit; }
.twb-open-anchor { display:inline-flex; flex:none; align-self:center; }
.twb-open-split { display:inline-flex; align-items:stretch; box-sizing:border-box; height:24px; overflow:hidden; border:0.5px solid var(--dsw-alias-border-l4,rgba(120,130,150,.28)); border-radius:var(--dsw-radius-sm,6px); }
.twb-open-main, .twb-open-more { display:inline-flex; align-items:center; justify-content:center; border:0; background:none; color:var(--dsw-alias-label-primary); font:inherit; font-size:11px; line-height:16px; cursor:pointer; }
.twb-open-main { min-width:24px; gap:4px; padding:3px 5px; }
.twb-open-more { min-width:24px; padding:3px 4px 3px 3px; border-left:0.5px solid var(--dsw-alias-border-l4,rgba(120,130,150,.28)); color:var(--dsw-alias-label-secondary,#687385); }
.twb-open-main:hover:not(:disabled), .twb-open-more:hover:not(:disabled) { background:var(--dsw-alias-interactive-bg-hover,rgba(125,135,155,.09)); }
.twb-open-main:focus-visible, .twb-open-more:focus-visible { outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-alias-state-business-primary,#3478f6); outline-offset:-2px; }
.twb-open-main:disabled, .twb-open-more:disabled { cursor:default; opacity:.55; }
.twb-open-icon { display:block; width:14px; height:14px; object-fit:contain; flex:none; }
.twb-close { appearance:none; border:0; border-radius:8px; width:26px; height:26px; padding:0; background:transparent; color:var(--dsw-alias-label-secondary,#687385); font-size:18px; line-height:1; cursor:pointer; }
.twb-close:hover { background:var(--dsw-alias-bg-layer-2,rgba(125,135,155,.08)); color:var(--dsw-alias-label-primary,#25303e); }
.twb-close:focus-visible { outline:2px solid var(--twb-blue); outline-offset:1px; }
.twb-close:disabled { opacity:.5; cursor:default; }
.twb-progress { height:3px; margin:0 12px; border-radius:99px; background:rgba(125,135,155,.14); overflow:hidden; }
.twb-progress > i { display:block; height:100%; min-width:4px; border-radius:inherit; background:linear-gradient(90deg,#3478f6,#72a8ff); transition:width .4s ease; }
.twb-progress[data-tone="green"] > i { background:linear-gradient(90deg,#16a064,#4fd195); }
.twb-progress[data-tone="red"] > i { background:linear-gradient(90deg,#dc3d43,#f0767b); }
.twb-body { margin-top:0; padding:12px 16px 14px; border-top:1px solid var(--dsw-alias-border-l1,rgba(120,130,150,.2)); background:var(--dsw-alias-bg-layer-1,var(--dsw-specific-menu)); }
.twb-prompt { margin:0 0 12px; font-size:12.5px; line-height:1.65; color:var(--dsw-alias-label-primary,#25303e); display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; overflow:hidden; overflow-wrap:anywhere; }
.twb-meta { display:flex; flex-wrap:wrap; gap:6px; margin:8px 0; }
.twb-chip { display:inline-flex; align-items:center; padding:2px 7px; border-radius:7px; border:1px solid var(--dsw-alias-border-l1,rgba(120,130,150,.24)); font-size:11.5px; color:var(--dsw-alias-label-secondary,#687385); }
.twb-chip b { margin-left:4px; color:var(--dsw-alias-label-primary,#25303e); font-weight:600; }
.twb-controls { display:flex; flex-wrap:wrap; align-items:center; gap:8px 16px; margin:0 0 9px; }
.twb-control-label { flex:none; color:var(--dsw-alias-label-secondary,#687385); font-size:11.5px; }
.twb-model-field, .twb-switch-field { display:inline-flex; align-items:center; gap:6px; }
.twb-model-field .twb-control-label { margin-right:0; }
.twb-region { margin-left:auto; }
.twb-model-note { margin:0 0 14px; color:var(--dsw-alias-label-secondary,#687385); font-size:11.5px; line-height:1.5; }
.twb-price { display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px 14px; padding:11px 14px; border:1px solid var(--dsw-alias-border-l1,rgba(120,130,150,.22)); border-radius:10px; background:transparent; color:var(--dsw-alias-label-primary); font-size:12px; }
.twb-price-label { color:var(--dsw-alias-label-secondary,#687385); }
.twb-credit-amount { display:inline-flex; align-items:center; gap:8px; margin-left:auto; color:var(--twb-brand-yellow); }
.twb-credit-icon { display:block; flex:none; }
.twb-credit-amount strong { margin:0; font-size:30px; line-height:1; font-weight:700; letter-spacing:-.02em; font-variant-numeric:tabular-nums; color:var(--dsw-alias-label-primary,#25303e); }
.twb-credit-unit { margin-left:1px; color:var(--dsw-alias-label-secondary,#687385); font-size:12px; }
.twb-wallet { margin-left:4px; color:var(--dsw-alias-label-secondary,#687385); font-variant-numeric:tabular-nums; }
.twb-note { margin-top:10px; color:var(--dsw-alias-label-secondary,#687385); font-size:11.5px; line-height:1.55; }
.twb-warn { margin-top:10px; padding:9px 11px; border-radius:8px; color:var(--dsw-alias-state-warn-primary,#a55a00); background:rgba(217,119,6,.08); font-size:11.8px; line-height:1.5; }
.twb-error { margin-top:10px; padding:9px 11px; border-radius:8px; color:var(--dsw-alias-state-error-primary,#b4232a); background:rgba(220,61,67,.08); font-size:12px; line-height:1.5; overflow-wrap:anywhere; }
.twb-login-note { margin-top:10px; padding:10px 12px; border:1px solid rgba(249,207,0,.4); border-radius:8px; background:rgba(249,207,0,.10); color:var(--dsw-alias-label-primary); font-size:12px; line-height:1.5; }
.twb-login-panel { display:flex; flex-direction:column; gap:9px; margin-top:12px; padding:12px; border:1px solid var(--dsw-alias-border-l1,rgba(120,130,150,.22)); border-radius:10px; }
.twb-login-title { font-size:12.5px; font-weight:600; }
.twb-login-sub { color:var(--dsw-alias-label-secondary,#687385); font-size:11.5px; line-height:1.5; }
.twb-login-row { display:flex; flex-wrap:wrap; align-items:center; gap:9px 12px; }
.twb-login-code { align-self:flex-start; padding:4px 10px; border-radius:8px; background:var(--dsw-alias-bg-layer-2,rgba(125,135,155,.08)); font-family:ui-monospace,SFMono-Regular,Menlo,monospace; font-size:20px; font-weight:700; letter-spacing:.12em; user-select:all; }
.twb-login-link { color:var(--twb-blue); font-size:12px; font-weight:600; text-decoration:none; }
.twb-login-link:hover { text-decoration:underline; }
.twb-actions { display:flex; align-items:center; flex-wrap:wrap; gap:9px; margin-top:14px; }
.twb-confirm-row { display:flex; justify-content:flex-end; margin-top:14px; }
.twb-small { color:var(--dsw-alias-label-secondary,#687385); font-size:11px; }
.twb-progress-row { display:flex; justify-content:space-between; align-items:center; gap:10px; margin-top:12px; font-size:12px; }
.twb-progress-row b { font-size:13px; font-variant-numeric:tabular-nums; }
.twb-offline { padding:0 12px 6px; font-size:11px; color:var(--dsw-alias-state-warn-primary,#a55a00); }
@media (prefers-reduced-motion: reduce) { .twb-progress > i { transition:none; } }
`

    function msg(error) {
      if (!error) return ''
      if (typeof error === 'string') return error
      return `${error.code ? `[${error.code}] ` : ''}${error.message || '操作失败'}`
    }
    function errorOf(payload) {
      if (payload?.ok !== false && !payload?.error) return ''
      return msg(payload?.error) || payload?.text || '操作失败'
    }
    function api(path, body) {
      const url = new URL(`${ROUTE}${path}`, document.baseURI)
      const options = body === undefined
        ? { credentials: 'same-origin', cache: 'no-store' }
        : { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }
      return fetch(url, options).then(async response => {
        let data
        try { data = await response.json() } catch { throw new Error(`HTTP ${response.status}`) }
        if (!response.ok && data?.error === undefined) throw new Error(`HTTP ${response.status}`)
        return data
      })
    }
    function fmtTime(iso) {
      if (!iso) return '—'
      const date = new Date(iso)
      return Number.isNaN(date.getTime()) ? '—' : date.toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' })
    }
    function mmss(ms) {
      const seconds = Math.max(0, Math.ceil(ms / 1000))
      return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
    }
    function assetTitle(quote) {
      if (!quote) return '3D 任务'
      const operationPrefix = quote.operation && quote.operation !== 'generate' ? `${quote.operationLabel || quote.operation} · ` : ''
      const displayName = String(quote.displayName || '').trim()
      if (displayName) return `${operationPrefix}${displayName}`
      if (quote.name && !/^tripo-wb-[0-9a-f]{8}$/i.test(quote.name)) return `${operationPrefix}${quote.name.replace(/[-_]+/g, ' ')}`
      if (quote.inputKind === 'text' && quote.input?.prompt) {
        const prompt = String(quote.input.prompt).trim()
        return `${operationPrefix}${prompt.length > 26 ? `${prompt.slice(0, 26)}…` : prompt}`
      }
      if (operationPrefix) return `${operationPrefix}3D 任务`
      return quote.inputKind === 'multiview' ? '多视图重建' : quote.inputKind === 'image' ? '图生 3D' : '文生 3D'
    }
    function quoteCostKind(quote) {
      if (quote?.costKind) return quote.costKind
      if (quote?.estimatedCredits == null) return 'unknown'
      return quote.estimatedCredits === 0 ? 'free' : 'estimated'
    }
    function quoteCostLabel(quote) {
      const kind = quoteCostKind(quote)
      return kind === 'unknown' ? '费用未预估' : kind === 'free' ? '免费' : `${quote.estimatedCredits} 积分`
    }
    function operationParamEntries(quote) {
      const params = quote?.operationParams || {}
      const value = item => Array.isArray(item) ? item.join('、') : typeof item === 'boolean' ? (item ? '开启' : '关闭') : String(item)
      const entries = []
      if (quote?.operation === 'texture') {
        entries.push(['贴图质量', value(params.textureQuality)])
        entries.push(['PBR', value(params.pbr)])
        if (params.textureAlignment) entries.push(['贴图对齐', value(params.textureAlignment)])
        if (params.texturePrompt) entries.push(['贴图描述', value(params.texturePrompt)])
        if (params.textureModel) entries.push(['贴图模型', value(params.textureModel)])
      } else if (quote?.operation === 'convert') {
        entries.push(['格式', params.format])
        if (params.faceLimit !== undefined) entries.push(['面数上限', value(params.faceLimit)])
        if (params.textureSize !== undefined) entries.push(['贴图尺寸', value(params.textureSize)])
        if (params.textureFormat) entries.push(['贴图格式', value(params.textureFormat)])
        if (params.quad !== undefined) entries.push(['四边面', value(params.quad)])
        if (params.flattenBottom !== undefined) entries.push(['底部压平', value(params.flattenBottom)])
        if (params.fbxPreset) entries.push(['FBX 预设', params.fbxPreset])
        if (params.exportOrientation) entries.push(['导出朝向', params.exportOrientation])
        if (params.scaleFactor !== undefined) entries.push(['缩放', value(params.scaleFactor)])
        if (params.pivotToCenterBottom !== undefined) entries.push(['原点底部居中', value(params.pivotToCenterBottom)])
        if (params.exportVertexColors !== undefined) entries.push(['导出顶点色', value(params.exportVertexColors)])
      } else if (quote?.operation === 'decimate') {
        entries.push(['目标面数', params.faceLimit === undefined ? '自动' : value(params.faceLimit)])
        entries.push(['处理模型', value(params.model)])
        entries.push(['四边面', value(params.quad)])
        entries.push(['烘焙', value(params.bake)])
        entries.push(['同时展开 UV', value(params.smartUv)])
      } else if (quote?.operation === 'uv') {
        entries.push(['烘焙', value(params.bake)])
        if (params.exportOrientation) entries.push(['导出朝向', params.exportOrientation])
      } else if (quote?.operation === 'rig-check') {
        entries.push(['检测内容', '可绑定性与推荐体型'])
      } else if (quote?.operation === 'rig') {
        entries.push(['绑定体型', value(params.rigType)])
        entries.push(['Rig 模型', value(params.model)])
        if (params.spec) entries.push(['骨架规范', value(params.spec)])
        entries.push(['导出格式', String(params.outFormat || 'glb').toUpperCase()])
      } else if (quote?.operation === 'retarget') {
        entries.push(['动画', value(params.animations || [])])
        entries.push(['动画数量', String((params.animations || []).length)])
        entries.push(['导出格式', String(params.outFormat || 'glb').toUpperCase()])
        entries.push(['原地动画', value(params.animateInPlace === true)])
      } else if (quote?.operation === 'segment') {
        entries.push(['分割粒度', value(params.granularity)])
        entries.push(['按连通分量拆分', value(params.splitByConnectivity)])
      } else if (quote?.operation === 'complete') {
        entries.push(['补洞模式', params.completionMode === 'quick_cap' ? '快速封口' : 'AI 补全'])
      } else if (quote?.operation === 'smartsegment') {
        entries.push(['管线', value(params.segType)])
        entries.push(['分割粒度', value(params.granularity)])
        if (params.hint) entries.push(['提示', value(params.hint)])
      }
      return entries
    }
    function quoteFillText(quote, model, texture, pbr) {
      if (quote?.operation && quote.operation !== 'generate') {
        const sanitize = item => String(item).replace(/[｜\r\n]+/g, ' ')
        const source = sanitize(quote.sourceTaskId || quote.input?.taskId || '')
        const label = sanitize(quote.operationLabel || quote.operation)
        const detail = operationParamEntries(quote).map(([key, value]) => `${sanitize(key)}：${sanitize(value)}`).join('｜')
        return `请对来源任务 ${source} 执行「${label}」。\n【操作：${label}｜${detail ? `${detail}｜` : ''}来源任务：${source}｜报价ID：${quote.quoteId}】`
      }
      const base = quote?.input?.kind === 'text'
        ? quote.input.prompt
        : `请使用此前提供的${quote?.inputKind === 'multiview' ? '多视图参考图' : '参考图'}按以下配置生成`
      return `${base}\n【模型：${model}｜贴图：${texture ? '开启' : '关闭'}｜PBR：${pbr ? '开启' : '关闭'}｜报价ID：${quote.quoteId}】`
    }
    function roleLabel(role) { return { front: '正面', back: '背面', left: '左侧', right: '右侧' }[role] || role }
    function humanError(error) { return errorOf({ error }) || '操作失败' }
    function snapshotIsActive(snap) {
      if (!snap?.ok) return false
      const quote = snap.quote
      const task = snap.task
      const rigCheckDone = task?.type === 'animate_prerigcheck' || quote?.operation === 'rig-check'
      return ['estimated', 'submitting', 'uncertain'].includes(quote?.status)
        || (quote?.status === 'accepted' && !task)
        || ['queued', 'running', 'unknown'].includes(task?.status)
        || (task?.status === 'succeeded' && !(task.primaryPath || task.modelPath) && !rigCheckDone)
    }

    function useNow(enabled) {
      const [now, setNow] = useState(Date.now())
      useEffect(() => {
        if (!enabled) return undefined
        setNow(Date.now())
        const timer = window.setInterval(() => setNow(Date.now()), 1000)
        return () => window.clearInterval(timer)
      }, [enabled])
      return now
    }

    function useDock(sessionId) {
      const [snap, setSnap] = useState(null)
      const [offline, setOffline] = useState('')
      const [revision, setRevision] = useState(0)
      useEffect(() => {
        setSnap(null)
        setOffline('')
      }, [sessionId])
      useEffect(() => {
        if (!sessionId) return undefined
        let cancelled = false
        let timer
        const loop = async () => {
          try {
            const next = await api(`dock?sessionId=${encodeURIComponent(sessionId)}`)
            if (cancelled) return
            if (next?.ok) { setSnap(next); setOffline('') } else { setOffline(errorOf(next) || '无法读取任务状态') }
            timer = window.setTimeout(loop, snapshotIsActive(next) ? 900 : 2600)
          } catch (error) {
            if (cancelled) return
            setOffline(String(error?.message || error))
            timer = window.setTimeout(loop, 3000)
          }
        }
        void loop()
        return () => { cancelled = true; if (timer) window.clearTimeout(timer) }
      }, [sessionId, revision])
      return { snap, offline, refresh: () => setRevision(value => value + 1) }
    }

    function OpenAppIcon({ source, size = 14 }) {
      const [failed, setFailed] = useState(false)
      if (!source || failed) return h(DshRightUpIcon, { size })
      return h('img', { className: 'twb-open-icon', src: source, width: size, height: size, alt: '', draggable: false, onError: () => setFailed(true) })
    }

    // Mirrors DSH's native OpenTargetButton in compact form: a default-app
    // button plus the file app menu and "show in file manager" footer.
    function FileOpenControl({ path, desktopFiles, onError }) {
      const [desktop, setDesktop] = useState(null)
      const [applications, setApplications] = useState([])
      const [loading, setLoading] = useState(true)
      const [failed, setFailed] = useState(false)
      const [busy, setBusy] = useState(false)
      const [menuOpen, setMenuOpen] = useState(false)

      useEffect(() => {
        if (!path || !desktopFiles || typeof desktopFiles.canOpen !== 'function') { setDesktop(false); setLoading(false); return undefined }
        let cancelled = false
        const aborter = new AbortController()
        setDesktop(null); setLoading(true); setFailed(false); setApplications([]); setMenuOpen(false)
        void (async () => {
          let allowed = false
          try {
            const result = await desktopFiles.canOpen()
            allowed = result?.ok === true && result.value === true
          } catch {}
          if (cancelled) return
          setDesktop(allowed)
          if (!allowed) { setLoading(false); return }
          try {
            const result = await desktopFiles.applications({ path }, aborter.signal)
            if (cancelled) return
            if (result?.ok) { setApplications(Array.isArray(result.value) ? result.value : []); setFailed(false) }
            else setFailed(true)
          } catch { if (!cancelled) setFailed(true) }
          finally { if (!cancelled) setLoading(false) }
        })()
        return () => { cancelled = true; aborter.abort() }
      }, [path, desktopFiles])

      if (!path || desktop !== true || loading) return null

      const preferred = applications.find(app => app.default === true) || applications[0]
      const revealDefault = applications.length === 0
      const primaryLabel = preferred ? `用 ${preferred.name} 打开` : '显示文件位置'
      const primaryIcon = revealDefault
        ? h(DshFolderOpenIcon, { size: 14 })
        : h(OpenAppIcon, { source: preferred?.icon ?? null, size: 14 })
      const items = [
        ...applications.map(app => ({
          id: `app:${app.id}`,
          icon: h(OpenAppIcon, { source: app.icon, size: 14 }),
          label: app.id === preferred?.id ? `${app.name}（默认）` : app.name,
        })),
        ...(failed ? [{ id: 'unavailable', label: '无法读取应用列表', disabled: true }] : []),
      ]
      const footer = [{
        id: 'reveal',
        icon: h(DshFolderOpenIcon, { size: 16 }),
        label: revealDefault ? '显示文件位置（默认）' : '显示文件位置',
      }]

      const run = async operation => {
        if (busy) return
        setMenuOpen(false)
        setBusy(true)
        onError?.('')
        try {
          let result
          if (operation.kind === 'reveal') result = await desktopFiles.open({ path, action: 'reveal' })
          else if (operation.kind === 'application') result = await desktopFiles.open({ path, application: operation.id })
          else result = await desktopFiles.open({ path })
          if (result?.ok !== true) throw new Error(result?.error?.message || '系统未能打开该模型文件')
        } catch (error) {
          onError?.(`无法打开模型文件：${String(error?.message || error)}`)
        } finally { setBusy(false) }
      }
      const primary = () => {
        if (busy) return
        if (revealDefault) return run({ kind: 'reveal' })
        if (preferred && preferred.default !== true) return run({ kind: 'application', id: preferred.id })
        return run({ kind: 'default' })
      }

      return h(DshMenu, {
        className: 'twb-open-anchor',
        open: menuOpen && !busy,
        autoFocus: true,
        portal: true,
        dense: true,
        align: 'end',
        items,
        footer,
        onClose: () => setMenuOpen(false),
        onSelect: id => {
          setMenuOpen(false)
          if (id === 'reveal') void run({ kind: 'reveal' })
          else if (id.startsWith('app:')) void run({ kind: 'application', id: id.slice(4) })
        },
        anchor: h('div', { className: 'twb-open-split', 'data-open-target': 'file' },
          h('button', { type: 'button', className: 'twb-open-main', disabled: busy, 'aria-label': primaryLabel, title: primaryLabel, onClick: primary }, primaryIcon),
          h('button', {
            type: 'button', className: 'twb-open-more', disabled: busy,
            'aria-haspopup': 'menu', 'aria-expanded': menuOpen, 'aria-label': '更多打开方式', title: '更多打开方式',
            onClick: () => setMenuOpen(value => !value),
          }, h(DshChevronDown, { size: 10 }))),
      })
    }

    function TripoDock({ session, input, inputActions, openViewer, desktopFiles }) {
      const sessionId = session?.sessionId
      const { snap, offline, refresh } = useDock(sessionId)
      const [expanded, setExpanded] = useState(true)
      const [busy, setBusy] = useState('')
      const [repricing, setRepricing] = useState(false)
      const [actionError, setActionError] = useState('')
      const [viewerError, setViewerError] = useState('')
      const [sourcePreviewError, setSourcePreviewError] = useState('')
      const [selection, setSelection] = useState({ model: '', texture: true, pbr: false })
      const [replaceArmed, setReplaceArmed] = useState(false)
      const [loginRegion, setLoginRegion] = useState('cn')
      const [loginStage, setLoginStage] = useState('idle')
      const [loginGrant, setLoginGrant] = useState(null)
      const [loginBusy, setLoginBusy] = useState(false)
      const [loginError, setLoginError] = useState('')
      const claiming = useRef(false)
      const previewClaiming = useRef(false)
      const quote = snap?.quote || null
      const task = snap?.task || null
      const quoteId = quote?.quoteId || task?.quoteId || ''
      const isOperation = Boolean(quote?.operation && quote.operation !== 'generate')
      const costKind = quoteCostKind(quote)
      const diagnostics = task?.diagnostics || null
      const isRigCheck = quote?.operation === 'rig-check' || task?.type === 'animate_prerigcheck'
      const isSmartSegment = quote?.operation === 'smartsegment' || String(task?.type ?? '').startsWith('smartsegment_')
      const segmentedParts = Array.isArray(diagnostics?.parts) ? diagnostics.parts : []
      const diagnosticSuccess = Boolean(task && task.status === 'succeeded' && isRigCheck)
      const finalSuccess = Boolean(task && task.status === 'succeeded' && (task.primaryPath || task.modelPath))
      const sourcePreviewTaskId = quote?.sourcePreviewTaskId || ''
      const sourcePreviewOpenedAt = quote?.sourcePreviewOpenedAt || ''
      const now = useNow(quote?.status === 'estimated')

      useEffect(() => {
        if (!quoteId) return
        setExpanded(true)
        setReplaceArmed(false)
        setRepricing(false)
        setActionError('')
        setViewerError('')
        setSourcePreviewError('')
        if (quote) setSelection({ model: quote.requestedModel || quote.model || MODEL_OPTIONS[0].value, texture: quote.texture !== false, pbr: quote.pbr === true })
        if (quote && !quote.needsLogin) {
          setLoginStage('idle'); setLoginGrant(null); setLoginError(''); setLoginBusy(false)
        }
      }, [quoteId])

      useEffect(() => {
        if (finalSuccess) { setExpanded(false); setActionError('') }
      }, [finalSuccess])

      useEffect(() => {
        setReplaceArmed(false)
      }, [input?.draft])

      useEffect(() => {
        if (!task || task.status !== 'succeeded' || !task.modelPath || snap?.presented || claiming.current) return undefined
        claiming.current = true
        let cancelled = false
        const fail = error => {
          claiming.current = false
          if (!cancelled) { setViewerError(String(error?.message || error)); setExpanded(true) }
        }
        api('action', { action: 'claim-open', taskId: task.taskId }).then(result => {
          if (!result?.ok || !result.shouldOpen) { claiming.current = false; return }
          if (cancelled) return
          try { Promise.resolve(openViewer(task.taskId)).then(() => refresh(), fail).catch(fail) } catch (error) { fail(error) }
        }).catch(() => { claiming.current = false })
        return () => { cancelled = true; claiming.current = false }
      }, [task?.taskId, task?.status, task?.modelPath, snap?.presented])

      useEffect(() => {
        if (!quoteId || !sourcePreviewTaskId || sourcePreviewOpenedAt) return undefined
        if (!quote || quote.status !== 'estimated' || quote.taskId || task || finalSuccess) return undefined
        if (previewClaiming.current) return undefined
        previewClaiming.current = true
        let cancelled = false
        api('action', { action: 'claim-source-preview', quoteId }).then(result => {
          previewClaiming.current = false
          if (!result?.ok || !result.shouldOpen) {
            if (result?.reason === 'already-opened' && !cancelled) refresh()
            return
          }
          if (cancelled) return
          const sync = () => { if (!cancelled) refresh() }
          try {
            Promise.resolve(openViewer(result.taskId, { preview: true })).then(sync, error => {
              if (!cancelled) { setSourcePreviewError(String(error?.message || error)); setExpanded(true) }
              sync()
            })
          } catch (error) {
            setSourcePreviewError(String(error?.message || error)); setExpanded(true); sync()
          }
        }).catch(error => {
          previewClaiming.current = false
          if (!cancelled) { setSourcePreviewError(String(error?.message || error)); setExpanded(true) }
        })
        return () => { cancelled = true; previewClaiming.current = false }
      }, [quoteId, sourcePreviewTaskId, sourcePreviewOpenedAt, quote?.status, quote?.taskId, task?.taskId, finalSuccess])

      if (!quote && !task) return null

      const expiresAt = quote?.expiresAt ? Date.parse(quote.expiresAt) : NaN
      const remaining = Number.isFinite(expiresAt) ? expiresAt - now : 0
      const expired = quote?.status === 'expired' || Boolean(snap?.quoteExpired) || (quote?.status === 'estimated' && remaining <= 0)
      const saving = task?.status === 'succeeded' && !(task.primaryPath || task.modelPath) && !diagnosticSuccess
      const taskActive = Boolean(task && ['queued', 'running', 'submitting', 'unknown'].includes(task.status))
      const pct = Number.isFinite(task?.progress) ? Math.max(0, Math.min(100, task.progress)) : null
      let tone = 'blue'
      let label = '状态待确认'
      if (task) {
        if (task.status === 'running') { tone = 'blue'; label = `${isOperation ? '处理中' : '生成中'} ${pct ?? 0}%` }
        else if (task.status === 'queued') { tone = 'blue'; label = '已受理 · 排队中' }
        else if (task.status === 'succeeded') {
          if (diagnosticSuccess) {
            tone = diagnostics?.riggable === false ? 'amber' : 'green'
            label = diagnostics?.riggable === true ? `检测完成 · 可绑定${diagnostics.rigType ? ` · 推荐 ${diagnostics.rigType}` : ''}` : diagnostics?.riggable === false ? '检测完成 · 不可绑定' : '检测完成 · 结果待确认'
          } else {
            tone = 'green'; label = saving ? '已完成 · 正在保存' : `${isOperation ? '已完成' : '已生成'}${isSmartSegment && segmentedParts.length ? ` · ${segmentedParts.length} 个分件` : ''} · 实扣 ${task.actualCredits ?? task.reportedCredits ?? '—'} 积分`
          }
        }
        else if (task.status === 'failed') { tone = 'red'; label = isOperation ? '处理失败' : '生成失败' }
        else if (task.status === 'cancelled') { tone = 'muted'; label = '已取消' }
        else { tone = 'amber'; label = '状态待确认' }
      } else if (quote) {
        if (quote.needsLogin) { tone = expired ? 'muted' : 'amber'; label = expired ? '未登录 · 预估已过期' : (costKind === 'estimated' ? `未登录 · 预估 ${quote.estimatedCredits} 积分` : `未登录 · ${quoteCostLabel(quote)}`) }
        else if (quote.status === 'estimated') { tone = expired ? 'muted' : 'blue'; label = expired ? '报价已过期' : `待确认 · ${quoteCostLabel(quote)}` }
        else if (quote.status === 'submitting') { tone = 'blue'; label = '正在提交…' }
        else if (quote.status === 'uncertain') { tone = 'amber'; label = '提交结果待核对' }
        else if (quote.status === 'rejected') { tone = 'red'; label = 'Tripo 已拒绝' }
        else if (quote.status === 'failed') { tone = 'red'; label = '提交失败' }
        else if (quote.status === 'accepted') { tone = 'blue'; label = '已受理 · 正在同步任务' }
        else { tone = 'muted'; label = String(quote.status) }
      }

      const selectedModel = selection.model || quote?.requestedModel || quote?.model || MODEL_OPTIONS[0].value
      const selectedTexture = selection.model ? selection.texture : quote?.texture !== false
      const selectedPbr = selection.model ? selection.pbr : quote?.pbr === true
      const activeWork = taskActive || saving || quote?.status === 'submitting' || quote?.status === 'uncertain' || (quote?.status === 'accepted' && !task)
      const canDismiss = Boolean(quoteId) && !activeWork
      const enough = costKind === 'estimated'
        ? (!Number.isFinite(quote?.balanceAtQuote) || quote.balanceAtQuote >= quote.estimatedCredits)
        : (costKind === 'unknown' ? (!Number.isFinite(quote?.balanceAtQuote) || quote.balanceAtQuote > 0) : true)
      const editableQuote = Boolean(quote) && !task && ['estimated', 'expired', 'rejected', 'failed'].includes(quote.status)
      const loginLocked = loginStage === 'pending' || loginStage === 'finishing' || loginBusy
      const controlsDisabled = !editableQuote || repricing || Boolean(busy) || loginLocked
      const compactSuccess = finalSuccess && !viewerError && !actionError
      const showBody = expanded && !compactSuccess
      const advisories = Array.isArray(quote?.advisories) ? quote.advisories : []
      const backMissing = advisories.some(value => String(value).startsWith('MISSING_BACK_VIEW'))
      const coverage = advisories.find(value => String(value).startsWith('Multi-view coverage is partial'))
      if (repricing) { tone = 'blue'; label = '重新估价中…' }

      const runAction = async (name, body) => {
        if (busy) return
        setBusy(name); setActionError('')
        try {
          const result = await api('action', body)
          if (result?.ok === false) setActionError(errorOf(result) || '操作失败')
          refresh()
          return result
        } catch (error) { setActionError(String(error?.message || error)) } finally { setBusy('') }
      }
      const dismiss = () => runAction('dismiss', { action: 'dock-dismiss', quoteId })
      const reconcile = () => runAction('reconcile', { action: 'reconcile', quoteId })
      const reprice = async changes => {
        if (!editableQuote || repricing || busy || !quoteId) return false
        const previous = { model: selectedModel, texture: selectedTexture, pbr: selectedPbr }
        const next = { ...previous, ...changes }
        if (next.pbr) next.texture = true
        if (!next.texture) next.pbr = false
        setSelection(next); setReplaceArmed(false); setActionError(''); setRepricing(true)
        try {
          const result = await api('action', { action: 'reprice', quoteId, model: next.model, texture: next.texture, pbr: next.pbr })
          if (result?.ok === false) { setActionError(errorOf(result) || '重新估价失败'); setSelection(previous); setRepricing(false); return false }
          refresh()
          return true
        } catch (error) { setActionError(String(error?.message || error)); setSelection(previous); setRepricing(false); return false }
      }
      const finishLoginAndReprice = async () => {
        setLoginStage('finishing'); setLoginGrant(null); setLoginError('')
        const ok = await reprice({})
        if (!ok) { setLoginStage('idle'); setLoginError('登录成功，但重新估价失败，请再试一次。') }
      }
      const startLogin = async () => {
        if (loginBusy || !quoteId || !quote?.needsLogin) return
        setLoginBusy(true); setLoginError('')
        try {
          const result = await api('action', { action: 'login-start', quoteId, region: loginRegion })
          if (result?.ok === false) { setLoginError(errorOf(result) || '无法开始 Tripo 登录'); return }
          if (result.status === 'pending') {
            setLoginGrant({ ...result, region: result.region || loginRegion })
            setLoginStage('pending')
            return
          }
          if (result.status === 'logged_in' || result.status === 'already-authenticated') { await finishLoginAndReprice(); return }
          setLoginError('Tripo 登录未返回授权信息。')
        } catch (error) { setLoginError(String(error?.message || error)) } finally { setLoginBusy(false) }
      }
      const completeLogin = async () => {
        if (loginBusy || !quoteId) return
        setLoginBusy(true); setLoginError('')
        try {
          const result = await api('action', { action: 'login-complete', quoteId, region: loginGrant?.region || loginRegion })
          if (result?.ok === false) { setLoginError(errorOf(result) || 'Tripo 登录还没有完成'); return }
          if (result.status === 'pending') {
            setLoginGrant(previous => previous ? {
              ...previous,
              userCode: result.userCode ?? previous.userCode,
              verificationUrl: result.verificationUrl ?? previous.verificationUrl,
              expiresIn: result.expiresIn ?? previous.expiresIn,
              region: result.region ?? previous.region,
            } : previous)
            setLoginError('还没有检测到授权。请在浏览器中完成授权后，再点“我已完成授权”。')
            return
          }
          if (result.status === 'logged_in' || result.status === 'already-authenticated') { await finishLoginAndReprice(); return }
          setLoginError('Tripo 登录未返回有效状态。')
        } catch (error) { setLoginError(String(error?.message || error)) } finally { setLoginBusy(false) }
      }
      const confirmFill = () => {
        if (!quote || quote.status !== 'estimated' || expired || repricing || !enough || busy) return
        if (!inputActions || typeof inputActions.setDraft !== 'function' || (input && input.phase && input.phase !== 'plain')) {
          setActionError('输入框当前不可编辑，请等发送完成后再试。'); return
        }
        const text = quoteFillText(quote, selectedModel, selectedTexture, selectedPbr)
        if (input?.draft?.trim() && input.draft !== text && !replaceArmed) {
          setReplaceArmed(true); setActionError('输入框已有内容；再次点击“确认”将用当前报价替换。'); return
        }
        try {
          inputActions.setDraft(text)
          if (typeof inputActions.persistDraft === 'function') inputActions.persistDraft()
          setReplaceArmed(false); setActionError(''); setExpanded(false)
        } catch (error) { setActionError(String(error?.message || error)) }
      }
      const openLocal = () => {
        setViewerError('')
        try {
          const pending = openViewer(task.taskId)
          if (pending && typeof pending.catch === 'function') pending.catch(error => { setViewerError(String(error?.message || error)); setExpanded(true) })
        } catch (error) { setViewerError(String(error?.message || error)); setExpanded(true) }
      }
      const openSourcePreview = () => {
        if (!sourcePreviewTaskId) return
        setSourcePreviewError('')
        try {
          Promise.resolve(openViewer(sourcePreviewTaskId, { preview: true })).then(
            () => refresh(),
            error => { setSourcePreviewError(String(error?.message || error)); setExpanded(true); refresh() },
          )
        } catch (error) { setSourcePreviewError(String(error?.message || error)); setExpanded(true); refresh() }
      }

      const parts = []
      if (actionError) parts.push(h('div', { key: 'action-error', className: 'twb-error', role: 'alert' }, actionError))
      if (sourcePreviewError) {
        parts.push(h('div', { key: 'source-preview-error', className: 'twb-error', role: 'alert' }, `编辑前模型未能自动打开：${sourcePreviewError}。`))
        parts.push(h('div', { key: 'source-preview-retry', className: 'twb-actions' },
          h(DshButton, { variant: 'outline', size: 'sm', onClick: openSourcePreview }, '重新打开编辑前模型')))
      }
      if (viewerError) {
        parts.push(h('div', { key: 'viewer-error', className: 'twb-error', role: 'alert' }, `模型已生成，但自动打开右侧 3D 查看器失败：${viewerError}。`))
        parts.push(h('div', { key: 'viewer-retry', className: 'twb-actions' },
          h(DshButton, { variant: 'outline', size: 'sm', onClick: openLocal }, '重试 3D 查看器')))
      }

      if (quote && !finalSuccess) {
        const input = quote.input
        if (isOperation) {
          const sourceTaskId = quote.sourceTaskId || input?.taskId || ''
          const operationEntries = operationParamEntries(quote)
          parts.push(h('div', { key: 'operation-source', className: 'twb-prompt' },
            `操作：${quote.operationLabel || quote.operation} · 来源任务 ${String(sourceTaskId).slice(0, 8)}`))
          if (quote.sourceTaskId) {
            const previewNote = sourcePreviewError
              ? '编辑前模型未能在右侧打开，可在下方重试。'
              : sourcePreviewTaskId
                ? (sourcePreviewOpenedAt ? '编辑前模型已在右侧 3D 查看器打开。' : '正在右侧打开编辑前模型…')
                : '来源任务没有可预览的 GLB，右侧不会自动打开。'
            parts.push(h('div', { key: 'source-preview-note', className: 'twb-note' }, previewNote))
          }
          if (operationEntries.length) {
            parts.push(h('div', { key: 'operation-params', className: 'twb-controls' },
              operationEntries.map(([key, value]) => h('span', { key, className: 'twb-chip' }, key, h('b', null, value)))))
          }
        } else {
          if (input?.kind === 'text') parts.push(h('div', { key: 'prompt', className: 'twb-prompt', title: input.prompt }, input.prompt))
          else if (Array.isArray(input?.views) && input.views.length) parts.push(h('div', { key: 'prompt', className: 'twb-prompt' }, `参考图：${input.views.map(view => roleLabel(view.role)).join('、')}`))
          const models = MODEL_OPTIONS.some(option => option.value === selectedModel) ? MODEL_OPTIONS : [...MODEL_OPTIONS, { value: selectedModel, label: selectedModel }]
          parts.push(h('div', { key: 'controls', className: 'twb-controls' },
            h('span', { className: 'twb-model-field' },
              h('span', { className: 'twb-control-label' }, '模型'),
              h(DshSegmentedControl, {
                id: `twb-model-${quote.quoteId.slice(0, 8)}`,
                value: selectedModel,
                options: models.map(option => ({ value: option.value, label: option.label })),
                onChange: value => { void reprice({ model: value }) },
                label: '模型',
                disabled: controlsDisabled,
              })),
            h('span', { className: 'twb-switch-field' },
              h('span', { className: 'twb-control-label' }, '贴图'),
              h(DshSwitch, { checked: selectedTexture, onChange: next => { void reprice({ texture: next }) }, label: '贴图', title: '关闭贴图会同时关闭 PBR', disabled: controlsDisabled })),
            h('span', { className: 'twb-switch-field' },
              h('span', { className: 'twb-control-label' }, 'PBR'),
              h(DshSwitch, { checked: selectedPbr, onChange: next => { void reprice({ pbr: next }) }, label: 'PBR', title: 'PBR 需要开启贴图', disabled: controlsDisabled })),
            quote.region ? h('span', { className: 'twb-chip twb-region' }, '区域', h('b', null, quote.region))
              : quote.needsLogin ? h('span', { className: 'twb-chip twb-region' }, '区域', h('b', null, '登录后确认')) : null))
          const modelNote = MODEL_OPTIONS.find(option => option.value === selectedModel)?.note
          if (modelNote) parts.push(h('div', { key: 'model-note', className: 'twb-model-note', 'aria-live': 'polite' }, modelNote))
        }
        parts.push(h('div', { key: 'price', className: 'twb-price' },
          h('span', { className: 'twb-price-label' }, costKind === 'unknown' ? '操作费用' : '预计消耗'),
          h('span', { className: 'twb-credit-amount' },
            costKind === 'estimated' ? h(CreditIcon, { size: 30 }) : null,
            h('strong', null, repricing ? '…' : costKind === 'unknown' ? '费用未预估' : costKind === 'free' ? '免费' : quote.estimatedCredits),
            costKind === 'estimated' ? h('span', { className: 'twb-credit-unit' }, '积分') : null,
            repricing ? h('span', { className: 'twb-wallet' }, '重新估价中…') : null)))
        if (costKind === 'unknown') parts.push(h('div', { key: 'warn-unknown-cost', className: 'twb-warn' }, 'Tripo CLI 未返回该操作的估价，实际费用以任务结算为准；不会按 0 积分或免费处理。提交前仍会要求 DSH 原生审批。'))
        else if (quote.costSource === 'official-docs') parts.push(h('div', { key: 'warn-docs-cost', className: costKind === 'free' ? 'twb-note' : 'twb-warn' }, costKind === 'free'
          ? 'Tripo 官方文档标注该诊断为免费；仍会经过 DSH 原生审批。'
          : `费用来自 Tripo 官方文档列价 ${quote.estimatedCredits} 积分；该命令没有 dry-run，实际费用以任务结算为准。`))
        if (backMissing) parts.push(h('div', { key: 'warn-back', className: 'twb-warn' }, '未提供背面参考图，背面等未见区域可能被错误推断。'))
        else if (coverage) parts.push(h('div', { key: 'warn-coverage', className: 'twb-warn' }, coverage.replace('Multi-view coverage is partial; missing view slots: ', '多视图参考不完整，缺少：')))
        if (!enough) parts.push(h('div', { key: 'warn-balance', className: 'twb-error', role: 'alert' }, costKind === 'unknown'
          ? `API 余额为 ${quote.balanceAtQuote}：该操作费用未预估，但余额为 0 时仍不能提交，请先充值。`
          : `API 余额不足：当前报价需要 ${quote.estimatedCredits} 积分，余额仅 ${quote.balanceAtQuote}。`))
      }

      if (task) {
        if (diagnosticSuccess) {
          const resultText = diagnostics?.riggable === true
            ? `可绑定骨骼${diagnostics.rigType ? ` · 推荐体型：${diagnostics.rigType}` : ''}`
            : diagnostics?.riggable === false
              ? '该模型不适合绑定骨骼；建议调整或重新生成模型后再试。'
              : 'Tripo 已完成检测，但没有返回 riggable 结果，请查看任务详情。'
          parts.push(h('div', { key: 'rig-check-result', className: diagnostics?.riggable === false ? 'twb-error' : 'twb-note', role: 'status' }, `绑定检测完成：${resultText}`))
          parts.push(h('div', { key: 'rig-check-note', className: 'twb-note' }, 'rig-check 只做诊断，不修改原模型，也不生成新模型。'))
        } else if (task.status === 'queued' || task.status === 'running') {
          parts.push(h('div', { key: 'task-progress', className: 'twb-progress-row' },
            h('span', null, task.status === 'queued' ? 'Tripo 已受理，等待开始…' : `Tripo 正在${isRigCheck ? '检测模型' : isOperation ? '处理模型' : '生成模型'}…`),
            h('b', null, pct !== null ? `${pct}%` : '—')))
          const taskEstimate = costKind === 'unknown'
            ? '费用未预估，成功后按实扣结算'
            : costKind === 'free'
              ? '免费任务，成功后以结算为准'
              : `预计 ${task.estimatedCredits ?? quote?.estimatedCredits ?? '—'} 积分，成功后结算`
          parts.push(h('div', { key: 'task-note', className: 'twb-note' }, `任务 ${task.taskId.slice(0, 8)} · ${taskEstimate} · 更新于 ${fmtTime(task.updatedAt)}`))
        } else if (task.status === 'succeeded' && !(task.primaryPath || task.modelPath)) {
          parts.push(h('div', { key: 'task-saving', className: 'twb-note' }, 'Tripo 已完成，正在下载并校验产物文件…'))
        } else if (task.status === 'succeeded') {
          // The finished model lives in the right-side viewer; the compact header
          // carries only the native open-with control (see the head below).
        } else if (task.status === 'failed') {
          parts.push(h('div', { key: 'task-failed', className: 'twb-error', role: 'alert' }, task.error ? humanError(task.error) : `${isOperation ? '处理' : '生成'}失败。失败任务不扣费，冻结积分会自动退回。`))
        } else if (task.status === 'cancelled') {
          parts.push(h('div', { key: 'task-cancelled', className: 'twb-note' }, '任务已取消，冻结积分会自动退回。可让助手重新估价。'))
        } else {
          parts.push(h('div', { key: 'task-unknown', className: 'twb-note' }, '任务状态待确认。'))
        }
      } else if (quote) {
        if (quote.needsLogin) {
          if (expired) parts.push(h('div', { key: 'login-expired', className: 'twb-note' }, '这份未登录预估已过期；登录成功后会自动重新估价。'))
          parts.push(h('div', { key: 'login-note', className: 'twb-login-note' }, `${quote.authMessage || '尚未登录 Tripo。'} 当前为免费预估，登录后才能提交${isOperation ? '操作' : '生成'}。`))
          if (loginStage === 'finishing') {
            parts.push(h('div', { key: 'login-box', className: 'twb-login-panel' },
              h('div', { className: 'twb-login-sub' }, '登录成功，正在重新估价…')))
          } else if (loginStage === 'pending' && loginGrant) {
            const loginPrimaryStyle = { backgroundColor: 'var(--dsw-alias-label-primary)', color: 'var(--dsw-alias-label-primary-foreground)' }
            parts.push(h('div', { key: 'login-box', className: 'twb-login-panel' },
              h('div', { className: 'twb-login-title' }, '完成 Tripo 浏览器授权'),
              h('div', { className: 'twb-login-sub' }, '打开授权页，输入下面的一次性验证码并点击授权：'),
              h('div', { className: 'twb-login-code' }, loginGrant.userCode),
              h('div', { className: 'twb-login-row' },
                h('a', { className: 'twb-login-link', href: loginGrant.verificationUrl, target: '_blank', rel: 'noopener noreferrer' }, '打开 Tripo 授权页 ↗'),
                h(DshButton, { variant: 'primary', size: 'sm', disabled: loginBusy, onClick: () => { void completeLogin() }, style: loginPrimaryStyle }, loginBusy ? '检查中…' : '我已完成授权，继续'),
                h(DshButton, { variant: 'outline', size: 'sm', disabled: loginBusy, onClick: () => { setLoginStage('idle'); setLoginGrant(null); setLoginError('') } }, '重新选择站点')),
              h('div', { className: 'twb-login-sub' }, `验证码约 ${Math.max(1, Math.round((loginGrant.expiresIn || 900) / 60))} 分钟内有效。授权成功后自动重新估价，不会自动提交。`)))
          } else {
            const loginPrimaryStyle = { backgroundColor: 'var(--dsw-alias-label-primary)', color: 'var(--dsw-alias-label-primary-foreground)' }
            parts.push(h('div', { key: 'login-box', className: 'twb-login-panel' },
              h('div', { className: 'twb-login-sub' }, '选择你的 Tripo 账号所在站点：'),
              h('div', { className: 'twb-login-row' },
                h(DshSegmentedControl, {
                  id: 'twb-login-region', value: loginRegion,
                  options: [{ value: 'cn', label: '中国大陆' }, { value: 'ov', label: '海外' }],
                  onChange: setLoginRegion, label: 'Tripo 账号站点', disabled: loginBusy,
                }),
                h(DshButton, { variant: 'primary', size: 'sm', disabled: loginBusy, onClick: () => { void startLogin() }, style: loginPrimaryStyle }, loginBusy ? '正在启动…' : '登录 Tripo')),
              h('div', { className: 'twb-login-sub' }, '登录在浏览器里完成，插件不会接触 API Key。中国大陆：手机号 + 支付宝；海外：邮箱 + 外币卡。')))
          }
          if (loginError) parts.push(h('div', { key: 'login-error', className: 'twb-error', role: 'alert' }, loginError))
        } else if (expired) {
          parts.push(h('div', { key: 'expired', className: 'twb-note' }, isOperation
            ? '这张操作报价已过期，不能提交。让助手重新估价（免费）即可。'
            : '这张报价已过期，不能提交。修改模型、贴图或 PBR 可重新估价，或让助手重新估价（免费）。'))
        } else if (quote.status === 'estimated') {
          const composerBlocked = Boolean(input && input.phase && input.phase !== 'plain')
          parts.push(h('div', { key: 'confirm-row', className: 'twb-confirm-row' },
            h(DshButton, { variant: 'primary', size: 'sm', disabled: repricing || Boolean(busy) || !enough || composerBlocked || !inputActions, onClick: confirmFill, title: isOperation ? '将操作、来源任务、参数与报价 ID 填入输入框；不会自动发送或扣费' : '将 prompt、模型、贴图、PBR 与报价 ID 填入输入框；不会自动发送或扣费', style: { backgroundColor: 'var(--dsw-alias-label-primary)', color: 'var(--dsw-alias-label-primary-foreground)' } },
              repricing ? '重新估价中…' : (replaceArmed ? '确认替换' : '确认'))))
        } else if (quote.status === 'submitting') {
          parts.push(h('div', { key: 'submitting', className: 'twb-note' }, '正在将已批准的报价提交给 Tripo，请勿重复操作…'))
        } else if (quote.status === 'uncertain') {
          parts.push(h('div', { key: 'uncertain', className: 'twb-note' }, '提交结果不确定：Tripo 可能已受理。不要重交，Host 正在对账。'))
          parts.push(h('div', { key: 'reconcile', className: 'twb-actions' },
            h(DshButton, { variant: 'outline', size: 'sm', disabled: Boolean(busy), onClick: reconcile }, busy === 'reconcile' ? '正在核对…' : '立即核对账户任务')))
        } else if (quote.status === 'rejected') {
          parts.push(h('div', { key: 'rejected', className: 'twb-error', role: 'alert' }, quote.error ? humanError(quote.error) : 'Tripo 拒绝了本次请求。未创建任务、未扣费。'))
        } else if (quote.status === 'failed') {
          parts.push(h('div', { key: 'failed', className: 'twb-error', role: 'alert' }, quote.error ? humanError(quote.error) : '未能发起生成。请修复后重新估价。'))
        } else if (quote.status === 'accepted') {
          parts.push(h('div', { key: 'accepted-note', className: 'twb-note' }, 'Tripo 已受理，等待服务端任务记录…'))
        }
        if (quote.status === 'rejected' || quote.status === 'failed') parts.push(h('div', { key: 'reprice-hint', className: 'twb-note' }, isOperation ? '需要调整来源任务或参数时，让助手重新估价。' : '修改模型、贴图或 PBR 可重新估价。'))
      }

      if (offline && task?.status !== 'succeeded') parts.push(h('div', { key: 'offline', className: 'twb-note' }, `状态连接暂时中断：${offline}，正在重试…`))

      const headIdentity = [
        h('img', { key: 'logo', className: 'twb-brand-logo', src: new URL(`${ROUTE}assets/tripo-logo-mark.svg`, document.baseURI).href, alt: '', 'aria-hidden': 'true' }),
        h('span', { key: 'brand', className: 'twb-brand' }, 'Tripo 3D'),
        h('span', { key: 'name', className: 'twb-name' }, assetTitle(quote)),
        h('span', { key: 'badge', className: 'twb-badge', 'data-tone': tone, title: isSmartSegment && segmentedParts.length ? `分件：${segmentedParts.join('、')}` : undefined }, label),
        quote?.status === 'estimated' ? h('span', { key: 'count', className: 'twb-count' }, !expired && remaining > 0 ? mmss(remaining) : '已过期') : null,
      ]
      const headToggle = finalSuccess
        ? h('div', { className: 'twb-toggle twb-toggle-static' }, ...headIdentity)
        : h('button', { type: 'button', className: 'twb-toggle', 'aria-expanded': expanded, onClick: () => setExpanded(value => !value) },
            ...headIdentity,
            h('span', { key: 'chevron', className: 'twb-chevron', 'aria-hidden': 'true' }, expanded ? h(DshChevronUp, { size: 16 }) : h(DshChevronDown, { size: 16 })))

      return h('section', { className: 'twb-dock', 'data-twb-state': task?.status || quote?.status || 'unknown' },
        h('style', null, CSS),
        h('div', { className: 'twb-head' },
          headToggle,
          finalSuccess ? h(FileOpenControl, {
            path: task.primaryPath || task.modelPath,
            desktopFiles,
            onError: message => { setActionError(message); if (message) setExpanded(true) },
          }) : null,
          canDismiss ? h('button', { type: 'button', className: 'twb-close', disabled: Boolean(busy), title: '不再显示这张卡', 'aria-label': '不再显示', onClick: dismiss }, '×') : null),
        showBody ? h('div', { className: 'twb-body' }, parts) : null)
    }

    // The DSH Browser tab rejects the application's dsh-app:// origin (and the
    // authenticated loopback origin is not reachable from its sandbox). A
    // plugin-owned sidebar tab keeps the viewer inside the app origin, so the
    // same-origin viewer HTML and its model/state routes authenticate normally.
    function ViewerTab({ useTabInfo }) {
      const info = useTabInfo()
      const taskId = info?.tab?.navigation?.params?.taskId
      const preview = info?.tab?.navigation?.params?.preview === true || info?.tab?.navigation?.params?.preview === '1'
      let url = ''
      if (typeof taskId === 'string' && taskId) {
        const next = new URL(`${ROUTE}viewer?taskId=${encodeURIComponent(taskId)}`, document.baseURI)
        if (preview) next.searchParams.set('preview', '1')
        // Navigation revision changes on every "在右侧查看", so a stale or
        // failed embedded page is reloaded instead of staying on its old URL.
        next.searchParams.set('v', String(info?.tab?.navigation?.revision ?? 0))
        url = next.href
      }
      if (!url) return h('div', { style: { padding: '18px', color: 'var(--dsw-alias-label-secondary,#687385)' } }, '缺少模型任务编号，请从 Tripo 3D 悬浮卡重新打开。')
      return h('div', { style: { position: 'relative', width: '100%', height: '100%', minHeight: '360px', flex: '1 1 auto', overflow: 'hidden', background: '#111820' } },
        h('iframe', { src: url, title: '@gongch/Tripo3D Creator 模型查看器', allow: 'fullscreen', style: { position: 'absolute', inset: 0, display: 'block', width: '100%', height: '100%', border: 0, background: '#111820' } }))
    }

    clientDiag('module-evaluated', { loader: typeof window.__ModuleLoader__ })

    return {
      inject: ['slots', 'sidebarRight', 'sidebarRightTabs', 'remote', 'remote.desktopFiles'],
      apply(ctx) {
        clientDiag('apply-start', {})
        try {
          ctx.effect(() => ctx.sidebarRightTabs.register({
            id: VIEWER_TAB_ID,
            kind: VIEWER_TAB_KIND,
            title: () => '3D 查看器',
          }), 'gongch-tripo3d-creator-dsh: viewer tab type')
          ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register(
            { name: 'sidebar.right.pane.tab', key: VIEWER_TAB_ID },
            ViewerTab,
          ))
          const openViewer = (taskId, { preview = false } = {}) => {
            if (ctx.sidebarRight && typeof ctx.sidebarRight.openTab === 'function') return ctx.sidebarRight.openTab(VIEWER_TAB_KIND, { params: { taskId, ...(preview ? { preview: true } : {}) } })
            throw new Error('DSH right sidebar is unavailable')
          }
          ctx.slots.inject('conversation.input.dock', () => ctx.slots.register(
            { name: 'conversation.input.dock', id: '@gongch/dsh-tripo3d-creator', order: 20 },
            props => h(TripoDock, { ...props, openViewer, desktopFiles: ctx.remote?.desktopFiles ?? null }),
          ))
          clientDiag('apply-ready', { keys: ['conversation.input.dock', VIEWER_TAB_KIND] })
        } catch (error) {
          clientDiag('apply-error', { message: String(error?.message || error), stack: String(error?.stack || '').slice(0, 800) })
          throw error
        }
      },
    }
  },
})
