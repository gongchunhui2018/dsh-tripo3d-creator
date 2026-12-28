/*
 * @gongch/Tripo3D Creator — original project: https://github.com/gongchunhui2018/dsh-tripo3d-creator
 * Copyright (C) 2026 Gongch
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'

const $ = id => document.getElementById(id)
const query = new URLSearchParams(location.search)
const taskId = query.get('taskId') || ''
const isBeforeEditing = query.get('preview') === '1'
const TASK_TITLES = {
  text_to_model: '文生 3D 模型', image_to_model: '图生 3D 模型', multiview_to_model: '多视图重建模型',
  texture_model: '重新贴图模型', convert_model: '格式转换模型', highpoly_to_lowpoly: '减面模型', mesh_uv: 'UV 重展开模型',
  animate_rig: '绑定骨骼模型', animate_retarget: '预设动画模型', mesh_segmentation: '分割模型', mesh_completion: '补洞模型',
  smartsegment_model: '智能分割模型', smartsegment_image: '智能分割模型',
}
const stage = $('stage')
const loading = $('loading')
const fail = (message) => {
  $('errorText').textContent = String(message || '未知错误')
  $('error').style.display = 'flex'
  loading.classList.add('hidden')
}
if (!/^[0-9a-f-]{36}$/i.test(taskId)) fail('缺少有效的 taskId')
else {
  // The viewer is served at /plugin-tripo-wb/viewer and also runs inside an
  // iframe at that path, so sibling routes are relative to the viewer document.
  const modelUrl = new URL(`./model?taskId=${encodeURIComponent(taskId)}`, document.baseURI).href
  $('download').href = modelUrl
  fetch(new URL(`./state?taskId=${encodeURIComponent(taskId)}`, document.baseURI), { credentials: 'same-origin', cache: 'no-store' })
    .then(r => r.json()).then(state => {
      const task = state?.task
      if (!task) return
      const baseTitle = TASK_TITLES[task.type] || 'Tripo 模型'
      $('title').textContent = isBeforeEditing ? `编辑前模型 · ${baseTitle}` : baseTitle
      const bits = [task.type, `实扣 ${task.actualCredits ?? task.estimatedCredits ?? '—'} 积分`, task.updatedAt ? new Date(task.updatedAt).toLocaleString('zh-CN', { hour12: false }) : null].filter(Boolean)
      $('meta').textContent = bits.join(' · ')
      $('badge').textContent = isBeforeEditing ? `编辑前预览 · 来源任务 ${taskId.slice(0, 8)} · ${task.status}` : `任务 ${taskId.slice(0, 8)} · ${task.status}`
    }).catch(() => {})

  try {
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.06
    renderer.setClearColor(0x000000, 0)
    stage.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    const pmrem = new THREE.PMREMGenerator(renderer)
    const room = new RoomEnvironment()
    const envTexture = pmrem.fromScene(room, 0.04).texture
    scene.environment = envTexture
    room.dispose?.()
    pmrem.dispose()

    const hemi = new THREE.HemisphereLight(0xeaf4ff, 0x28364a, 1.15)
    scene.add(hemi)
    const key = new THREE.DirectionalLight(0xffffff, 1.7)
    key.position.set(2.5, 4.5, 4)
    scene.add(key)
    const rim = new THREE.DirectionalLight(0x9bc7ff, 0.8)
    rim.position.set(-3.5, 1.8, -4)
    scene.add(rim)

    const camera = new THREE.PerspectiveCamera(36, 1, 0.01, 100)
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.075
    controls.rotateSpeed = 0.72
    controls.zoomSpeed = 0.85
    controls.panSpeed = 0.7
    controls.minDistance = 0.05
    controls.autoRotate = true
    controls.autoRotateSpeed = 0.72
    controls.addEventListener('start', () => setSpin(false))

    let frame = 0
    let mixer = null
    let clock = new THREE.Clock()
    let defaultView = null
    const setSpin = enabled => { controls.autoRotate = Boolean(enabled); $('spin').setAttribute('aria-pressed', String(Boolean(enabled))) }
    $('spin').addEventListener('click', () => setSpin(!controls.autoRotate))
    $('reset').addEventListener('click', () => { if (defaultView) { camera.position.copy(defaultView.position); controls.target.copy(defaultView.target); controls.update() } })

    const resize = () => {
      const width = Math.max(1, stage.clientWidth); const height = Math.max(1, stage.clientHeight)
      renderer.setSize(width, height, false); camera.aspect = width / height; camera.updateProjectionMatrix()
    }
    new ResizeObserver(resize).observe(stage); resize()

    const animate = () => {
      requestAnimationFrame(animate)
      if (document.hidden) return
      const delta = Math.min(clock.getDelta(), 0.05)
      mixer?.update(delta)
      controls.update()
      renderer.render(scene, camera)
    }
    animate()

    new GLTFLoader().load(modelUrl, (gltf) => {
      const model = gltf.scene
      scene.add(model)
      model.updateMatrixWorld(true)
      const box = new THREE.Box3().setFromObject(model)
      const size = box.getSize(new THREE.Vector3())
      const center = box.getCenter(new THREE.Vector3())
      const radius = Math.max(size.length() * 0.5, 0.001)
      const distance = radius / Math.sin(THREE.MathUtils.degToRad(camera.fov * 0.5)) * 1.02
      const direction = new THREE.Vector3(1.18, 0.42, 1.95).normalize()
      const position = center.clone().addScaledVector(direction, distance)
      camera.position.copy(position); controls.target.copy(center)
      camera.near = Math.max(radius / 200, 0.001); camera.far = Math.max(radius * 200, 100); camera.updateProjectionMatrix()
      controls.minDistance = radius * 0.35; controls.maxDistance = radius * 14
      controls.update()
      defaultView = { position: position.clone(), target: center.clone() }
      if (gltf.animations?.length) {
        mixer = new THREE.AnimationMixer(model); mixer.clipAction(gltf.animations[0]).play()
        $('badge').textContent = `${isBeforeEditing ? '编辑前预览 · ' : ''}含动画 · ${gltf.animations.length} 个片段`
      }
      $('title').title = `${size.x.toFixed(2)} × ${size.y.toFixed(2)} × ${size.z.toFixed(2)}`
      loading.classList.add('hidden')
      window.__tripoWorkbenchViewer = { ready: true, taskId, animations: gltf.animations?.length ?? 0 }
    }, (event) => {
      if (event.lengthComputable && event.total > 0) {
        const pct = Math.min(100, Math.round(event.loaded / event.total * 100))
        $('progress').style.width = `${pct}%`
        $('loadingText').textContent = pct >= 99 ? '正在解析几何与纹理…' : `正在下载模型… ${pct}%`
      }
    }, (error) => fail(error?.message || '无法解析 GLB，或文件已被移动。'))
  } catch (error) {
    fail(error?.message || error)
  }
}
