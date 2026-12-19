// 3D-просмотр: строится целиком из документа. Порт SecondCamera + ContourMeshGenerator.
// План (x, y) с осью Y вниз переводится в three.js как (x, высота, y).

import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { OutlinePass } from 'three/examples/jsm/postprocessing/OutlinePass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { catalogEntry, MODEL_ROTATION, WATER_KIND_COLOR } from '../core/catalog'
import { bbox, outwardNormals } from '../core/geometry/polygon'
import { doorGeometry, edgeIndex } from '../core/geometry/doors'
import { openingBands } from '../core/geometry/openings'
import { offsetPolyline } from '../core/geometry/polyline'
import { add, closestOnSegment, cross, dist, lerp, mul, norm, perp, sub } from '../core/geometry/vec'
import { cutawayWalls, farEdgesOf } from '../core/geometry/cutaway'
import { wallLines, type WallLine, type WallOpening } from '../core/geometry/wallLines'
import { densifyRings, wallPolygons, type PolygonWithHoles } from '../core/geometry/walls'
import {
  edgeMaterials,
  pieceMaterialAt,
  wallEdgeKey,
  wallMasses,
  wallPieces,
  wallSegments,
  type WallMass,
  type WallSegment,
} from '../core/geometry/wallSegments'
import { findMaterial } from '../core/materials'
import type { Door, Item, Pipe, ProjectDoc, Vec2 } from '../core/model'
import { pipeEnds, pipePath, pipeRunFloor } from '../core/pipes/routing'
import { findItem, floorElevation, outlineOf, roomsOnFloor } from '../core/queries'
import type { PerfLine } from '../ui/perf'
import { readToken } from '../ui/tokens'
import { fitScale, loadModel } from './models'
import { surfaceMaterial } from './textures'

export interface BuildOptions {
  floor: number
  onlyCurrentFloor: boolean
  /** «Высота стен с обрезкой»: высокие только дальние от камеры наружные стены */
  cutaway: boolean
  /** материалы стен и полов текстурами; выключено — стены и полы цветом, как раньше */
  textures: boolean
}

/** цвет из токена style.css (материалам three.js var() недоступен) */
const tokenColor = (name: string) => new THREE.Color(readToken(name))
const SLAB = 0.02
/** диаметр трубы по умолчанию, мм */
const DEFAULT_PIPE_DIAMETER = 20
/** разнос холодной, горячей и рециркуляции в пучке, м */
const PIPE_SPACING = 0.03
/** WASD: скорость — доля расстояния до цели в секунду, в пределах, м/с */
const MOVE_RATE = 0.8
const MOVE_MIN = 1
const MOVE_MAX = 20
const MOVE_FAST = 3

/** положение камеры 3D: переживает переход в 2D (хранится в сторе редактора) */
export interface CameraView {
  position: [number, number, number]
  target: [number, number, number]
}

/** радиус трубы, м: реальный диаметр подводки из прибора-источника (16 или 20 мм) */
function pipeRadius(doc: ProjectDoc, pipe: Pipe): number {
  const d = findItem(doc, pipe.from)?.diameters[pipe.kind] ?? DEFAULT_PIPE_DIAMETER
  return d / 2000
}

const MOVE_KEYS: Record<string, [number, number]> = {
  KeyW: [0, 1],
  ArrowUp: [0, 1],
  KeyS: [0, -1],
  ArrowDown: [0, -1],
  KeyA: [-1, 0],
  ArrowLeft: [-1, 0],
  KeyD: [1, 0],
  ArrowRight: [1, 0],
}

/** клик, а не поворот камеры: указатель сместился меньше, px */
const CLICK_SLOP_PX = 5
/** период пульсации свечения труб выбранного прибора, мс */
const PIPE_PULSE_MS = 1200
/** прозрачность чужих труб, пока выбран прибор */
const PIPE_FADED_OPACITY = 0.25

const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

/** материал трубы и её концы — для подсветки труб выбранного прибора */
interface PipeMat {
  from: string
  to: string
  mat: THREE.MeshStandardMaterial
}

function isTyping(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)
}
/** высота обрезанных стен в режиме «Высота стен с обрезкой», м */
const CUTAWAY_HEIGHT = 0.3

/** курсор над сценой проверяется лучом не чаще, мс */
const HOVER_MS = 50

/**
 * Стены этажа — своя группа, чтобы при повороте камеры пересобирать только их.
 * Всё, что не зависит от камеры (куски стен, материалы, нормали холста), считается один раз на сборку.
 */
interface FloorWalls {
  floor: number
  height: number
  group: THREE.Group
  segments: WallSegment[]
  masses: WallMass[]
  /** внешние нормали рёбер холста — по ним на каждом кадре проверяется набор дальних стен */
  normals: Vec2[]
  skin: WallSkin | null
  wallMat: THREE.Material
  edgeMat: THREE.LineBasicMaterial
}

export class Scene3D {
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera: THREE.PerspectiveCamera
  private controls: OrbitControls
  private content = new THREE.Group()
  private raf = 0
  private ro: ResizeObserver
  private buildToken = 0
  private framed = false
  private doc: ProjectDoc | null = null
  private cutaway = false
  private textures = true
  private floorWalls: FloorWalls[] = []
  /** материалы, общие для пересборок стен: освобождаются при следующей сборке сцены */
  private kept: THREE.Material[] = []
  private lastHover = 0
  /** набор дальних рёбер, по которому построены стены; меняется — стены пересобираются */
  private cutawaySig = ''
  private viewChanged = false
  /** нажатые клавиши перемещения (WASD, стрелки) */
  private pressed = new Set<string>()
  private fast = false
  private lastFrame = performance.now()
  /** постобработка: обычный кадр + обводка выбранного прибора */
  private composer: EffectComposer
  private outline: OutlinePass
  /** группы приборов по id — для выбора кликом и обводки */
  private itemHolders = new Map<string, THREE.Group>()
  private pipeMats: PipeMat[] = []
  private selectedItem: string | null = null
  private raycaster = new THREE.Raycaster()
  private downAt: { x: number; y: number } | null = null
  /** последнее положение указателя над сценой — луч для курсора считается раз в кадр */
  private hoverAt: { x: number; y: number } | null = null
  /** замеры для счётчика производительности: копятся между снимками perfInfo() */
  private perf = {
    frames: 0,
    workSum: 0,
    workMax: 0,
    calls: 0,
    triangles: 0,
    lines: 0,
    buildMs: 0,
    wallsMs: 0,
    wallRebuilds: 0,
    shadowUpdates: 0,
  }

  /** onPick — клик по прибору (id) или мимо (null) */
  constructor(
    private host: HTMLElement,
    private onPick: (itemId: string | null) => void = () => {},
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true })
    this.renderer.setPixelRatio(window.devicePixelRatio)
    this.renderer.shadowMap.enabled = true
    // свет и геометрия неподвижны: карта теней пересчитывается только при смене сцены (invalidateShadows).
    // Иначе она рисуется на каждый renderer.render — а обводка выделения делает их три за кадр
    this.renderer.shadowMap.autoUpdate = false
    // счётчики отрисовки — за весь кадр (тени, сцена, обводка), а не за последний проход composer
    this.renderer.info.autoReset = false
    host.appendChild(this.renderer.domElement)

    this.scene.background = tokenColor('--scene-bg')
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.05, 500)
    this.camera.position.set(8, 10, 12)
    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.enableDamping = true
    // колесо приближает к точке под курсором, а не к центру сцены
    this.controls.zoomToCursor = true
    this.controls.maxPolarAngle = Math.PI / 2 - 0.02
    this.controls.addEventListener('change', () => (this.viewChanged = true))

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 1.6))
    const sun = new THREE.DirectionalLight(0xffffff, 1.6)
    sun.position.set(10, 20, 8)
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    Object.assign(sun.shadow.camera, { left: -20, right: 20, top: 20, bottom: -20 })
    this.scene.add(sun)
    const grid = new THREE.GridHelper(100, 100, tokenColor('--scene-grid-major'), tokenColor('--scene-grid-minor'))
    grid.position.y = -0.001
    this.scene.add(grid)
    this.scene.add(this.content)

    // кадр рисуется через composer: сверху — обводка выбранного прибора.
    // Свой рендер-таргет со сглаживанием, иначе composer теряет antialias рендерера
    const target = new THREE.WebGLRenderTarget(1, 1, { samples: 4, type: THREE.HalfFloatType })
    this.composer = new EffectComposer(this.renderer, target)
    this.composer.setPixelRatio(window.devicePixelRatio)
    this.composer.addPass(new RenderPass(this.scene, this.camera))
    this.outline = new OutlinePass(new THREE.Vector2(1, 1), this.scene, this.camera)
    const accent = tokenColor('--accent')
    this.outline.visibleEdgeColor.copy(accent)
    // за стенами обводка тусклее, но видна — прибор находится и за перегородкой
    this.outline.hiddenEdgeColor.copy(accent).multiplyScalar(0.45)
    this.outline.edgeStrength = 4
    this.outline.edgeThickness = 1
    this.outline.edgeGlow = 0
    this.composer.addPass(this.outline)
    this.composer.addPass(new OutputPass())

    const el = this.renderer.domElement
    el.addEventListener('pointerdown', this.onPointerDown)
    el.addEventListener('pointerup', this.onPointerUp)
    el.addEventListener('pointermove', this.onPointerMove)

    this.ro = new ResizeObserver(() => this.resize())
    this.ro.observe(host)
    this.resize()
    window.addEventListener('keydown', this.onKeyDown)
    window.addEventListener('keyup', this.onKeyUp)
    window.addEventListener('blur', this.onBlur)
    const loop = () => {
      const now = performance.now()
      this.renderer.info.reset()
      this.move(Math.min(0.1, (now - this.lastFrame) / 1000))
      this.lastFrame = now
      this.controls.update()
      if (this.viewChanged) {
        this.viewChanged = false
        this.updateCutaway()
      }
      this.updateHover()
      this.pulsePipes(now)
      if (this.renderer.shadowMap.needsUpdate) this.perf.shadowUpdates++
      this.composer.render()
      const p = this.perf
      const work = performance.now() - now
      p.frames++
      p.workSum += work
      p.workMax = Math.max(p.workMax, work)
      p.calls = this.renderer.info.render.calls
      p.triangles = this.renderer.info.render.triangles
      p.lines = this.renderer.info.render.lines
      this.raf = requestAnimationFrame(loop)
    }
    loop()
  }

  private onKeyDown = (e: KeyboardEvent) => {
    this.fast = e.shiftKey
    if (!(e.code in MOVE_KEYS) || isTyping(e) || e.ctrlKey || e.altKey || e.metaKey) return
    e.preventDefault()
    this.pressed.add(e.code)
  }

  private onKeyUp = (e: KeyboardEvent) => {
    this.fast = e.shiftKey
    this.pressed.delete(e.code)
  }

  /** окно потеряло фокус — keyup не придёт, иначе камера уедет сама */
  private onBlur = () => this.pressed.clear()

  /** WASD: камера и точка вращения сдвигаются вместе по горизонтали — ракурс тот же */
  private move(dt: number) {
    if (!this.pressed.size) return
    let fwd = 0
    let side = 0
    for (const code of this.pressed) {
      side += MOVE_KEYS[code][0]
      fwd += MOVE_KEYS[code][1]
    }
    if (!fwd && !side) return
    const look = this.controls.target.clone().sub(this.camera.position)
    const forward = new THREE.Vector3(look.x, 0, look.z)
    if (forward.lengthSq() < 1e-9) return
    forward.normalize()
    const right = new THREE.Vector3(-forward.z, 0, forward.x)
    const speed = Math.min(MOVE_MAX, Math.max(MOVE_MIN, look.length() * MOVE_RATE)) * (this.fast ? MOVE_FAST : 1)
    const step = forward.multiplyScalar(fwd).add(right.multiplyScalar(side)).normalize().multiplyScalar(speed * dt)
    this.camera.position.add(step)
    this.controls.target.add(step)
    this.viewChanged = true
  }

  // ─── Выбор прибора ─────────────────────────────────────────────────────

  private onPointerDown = (e: PointerEvent) => {
    this.downAt = e.button === 0 ? { x: e.clientX, y: e.clientY } : null
  }

  private onPointerUp = (e: PointerEvent) => {
    const d = this.downAt
    this.downAt = null
    // перетаскивание — это поворот камеры, а не выбор
    if (!d || e.button !== 0 || Math.hypot(e.clientX - d.x, e.clientY - d.y) > CLICK_SLOP_PX) return
    this.onPick(this.pickAt(e.clientX, e.clientY))
  }

  private onPointerMove = (e: PointerEvent) => {
    this.hoverAt = { x: e.clientX, y: e.clientY }
  }

  /** прибор под точкой экрана: первое попадание луча — стена или пол перед прибором его закрывают */
  pickAt(clientX: number, clientY: number): string | null {
    const rect = this.renderer.domElement.getBoundingClientRect()
    if (!rect.width || !rect.height) return null
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1)
    this.raycaster.setFromCamera(ndc, this.camera)
    const hit = this.raycaster.intersectObject(this.content, true).find((h) => h.object instanceof THREE.Mesh)
    for (let o: THREE.Object3D | null = hit?.object ?? null; o; o = o.parent) {
      if (typeof o.userData.itemId === 'string') return o.userData.itemId
    }
    return null
  }

  /** курсор-рука над прибором */
  private updateHover() {
    const h = this.hoverAt
    if (!h || this.downAt) return
    const now = performance.now()
    if (now - this.lastHover < HOVER_MS) return
    this.lastHover = now
    this.hoverAt = null
    this.renderer.domElement.style.cursor = this.pickAt(h.x, h.y) ? 'pointer' : ''
  }

  /** выбранный прибор обводится, его трубы светятся, остальные трубы — полупрозрачные */
  setSelection(itemId: string | null) {
    this.selectedItem = itemId
    this.applySelection()
  }

  private applySelection() {
    const id = this.selectedItem
    const holder = id ? this.itemHolders.get(id) : undefined
    this.outline.selectedObjects = holder ? [holder] : []
    for (const { from, to, mat } of this.pipeMats) {
      const own = !!id && (from === id || to === id)
      const faded = !!id && !own
      if (mat.transparent !== faded) mat.needsUpdate = true
      mat.transparent = faded
      mat.opacity = faded ? PIPE_FADED_OPACITY : 1
      mat.depthWrite = !faded
      mat.emissive.copy(own ? mat.color : new THREE.Color(0x000000))
      mat.emissiveIntensity = own ? 0.6 : 0
    }
  }

  /** свечение труб выбранного прибора пульсирует — как бегущий пунктир в 2D */
  private pulsePipes(now: number) {
    if (!this.selectedItem || reduceMotion()) return
    const k = 0.35 + 0.35 * (0.5 + 0.5 * Math.sin((now / PIPE_PULSE_MS) * Math.PI * 2))
    for (const { from, to, mat } of this.pipeMats) {
      if (from === this.selectedItem || to === this.selectedItem) mat.emissiveIntensity = k
    }
  }

  getView(): CameraView {
    const p = this.camera.position
    const t = this.controls.target
    return { position: [p.x, p.y, p.z], target: [t.x, t.y, t.z] }
  }

  /** поставить сохранённую камеру; первая сборка сцены после этого не перекадрирует этаж */
  setView(view: CameraView) {
    this.camera.position.set(...view.position)
    this.controls.target.set(...view.target)
    this.controls.update()
    this.framed = true
    this.viewChanged = true
  }

  private resize() {
    const w = this.host.clientWidth || 1
    const h = this.host.clientHeight || 1
    this.renderer.setSize(w, h)
    this.composer?.setSize(w, h)
    this.camera.aspect = w / h
    this.applyViewOffset()
  }

  /** отступы свободной области сцены (панели лежат поверх неё), px */
  private insets = { left: 0, right: 0 }

  setInsets(left: number, right: number) {
    this.insets = { left, right }
    this.applyViewOffset()
  }

  /** центр проекции — в середине свободной области, а не под панелью: туда же кадрируется этаж */
  private applyViewOffset() {
    const w = this.host.clientWidth || 1
    const h = this.host.clientHeight || 1
    const shift = (this.insets.left - this.insets.right) / 2
    if (Math.abs(shift) < 0.5) this.camera.clearViewOffset()
    else this.camera.setViewOffset(w, h, -shift, 0, w, h)
    this.camera.updateProjectionMatrix()
  }

  build(doc: ProjectDoc, opts: BuildOptions) {
    const t0 = performance.now()
    const token = ++this.buildToken
    disposeTree(this.content)
    this.content.clear()
    this.releaseKept()
    this.doc = doc
    this.cutaway = opts.cutaway
    this.textures = opts.textures
    this.floorWalls = []
    this.itemHolders.clear()
    this.pipeMats = []

    const floors = doc.floors
      .map((f) => f.index)
      .filter((f) => (opts.onlyCurrentFloor ? f === opts.floor : f <= opts.floor))

    for (const f of floors) {
      const base = floorElevation(doc, f)
      const height = doc.floors[f].ceilingHeight
      const group = new THREE.Group()
      group.position.y = base
      this.content.add(group)
      this.buildFloor(doc, f, height, group)
      void this.buildItems(doc, f, group, token)
    }
    this.buildPipes(doc, floors)
    this.applySelection()

    if (!this.framed) this.frame(doc, opts.floor)
    for (const w of this.floorWalls) this.buildWalls(doc, w)
    this.invalidateShadows()
    this.perf.buildMs = performance.now() - t0
  }

  private buildFloor(doc: ProjectDoc, floor: number, height: number, group: THREE.Group) {
    const rooms = roomsOnFloor(doc, floor)
    // плита под всем холстом (закрывает пол в проёмах), сверху — полы помещений цветом комнаты
    for (const room of rooms) {
      const isOutline = room.kind === 'outline'
      const geo = new THREE.ShapeGeometry(shape(room.vertices))
      geo.rotateX(-Math.PI / 2)
      // UV у ShapeGeometry — координаты плана в метрах, текстура ложится в настоящем масштабе
      const floorMat = this.textures && !isOutline ? findMaterial(room.floorMaterial) : undefined
      const mesh = new THREE.Mesh(
        geo,
        floorMat?.surfaces.includes('floor')
          ? surfaceMaterial(floorMat, { side: THREE.DoubleSide })
          : new THREE.MeshStandardMaterial({
              color: isOutline ? tokenColor('--scene-slab') : room.color,
              side: THREE.DoubleSide,
              roughness: 0.9,
            }),
      )
      mesh.position.y = isOutline ? SLAB / 2 : SLAB
      mesh.receiveShadow = true
      group.add(mesh)
    }
    // пока на этаже нет помещений, холст — только контур: без комнат стены были бы сплошным блоком
    if (!rooms.some((r) => r.kind === 'room')) return
    const walls = new THREE.Group()
    group.add(walls)
    // куски стен нужны срезу и запасному правилу материалов
    const segments = this.cutaway || this.textures ? wallSegments(doc, floor) : []
    const masses = segments.length ? wallMasses(doc, floor, segments) : []
    const skin = this.textures ? wallSkin(doc, floor, segments, masses) : null
    skin?.materials.forEach((m) => this.keep(m))
    const outline = rooms.find((r) => r.kind === 'outline')
    this.floorWalls.push({
      floor,
      height,
      group: walls,
      segments,
      masses,
      normals: outline ? outwardNormals(outline.vertices) : [],
      skin: skin?.skin ?? null,
      wallMat: this.keep(new THREE.MeshStandardMaterial({ color: tokenColor('--scene-wall'), roughness: 0.85 })),
      edgeMat: this.keep(new THREE.LineBasicMaterial({ color: tokenColor('--scene-edge') })),
    })
  }

  /** материал переживает пересборку стен при повороте камеры */
  private keep<T extends THREE.Material>(m: T): T {
    m.userData.keep = true
    this.kept.push(m)
    return m
  }

  private releaseKept() {
    for (const m of this.kept) m.dispose()
    this.kept = []
  }

  /** горизонтальное направление взгляда камеры в координатах плана */
  private viewDir(): Vec2 {
    const d = this.controls.target.clone().sub(this.camera.position)
    return { x: d.x, y: d.z }
  }

  private farSignature(): string {
    const dir = this.viewDir()
    return this.floorWalls.map((w) => [...farEdgesOf(w.normals, dir)].join(',')).join('|')
  }

  /** камера повернулась: стены пересобираются, только если сменился набор дальних стен */
  private updateCutaway() {
    if (!this.cutaway || !this.doc) return
    const sig = this.farSignature()
    if (sig === this.cutawaySig) return
    this.cutawaySig = sig
    const t0 = performance.now()
    for (const w of this.floorWalls) this.buildWalls(this.doc, w)
    this.perf.wallsMs = performance.now() - t0
    this.perf.wallRebuilds++
    this.invalidateShadows()
  }

  /** сцена изменилась — карта теней пересчитается на ближайшем кадре (один раз, сколько бы ни звали) */
  private invalidateShadows() {
    this.renderer.shadowMap.needsUpdate = true
  }

  /** снимок для счётчика производительности; среднее и максимум кадра — с прошлого снимка */
  perfInfo(): PerfLine[] {
    const p = this.perf
    const info = this.renderer.info
    const canvas = this.renderer.domElement
    const ms = (v: number) => `${v.toFixed(1)} мс`
    const num = (v: number) => v.toLocaleString('ru-RU')
    const avg = p.frames ? p.workSum / p.frames : 0
    const lines: PerfLine[] = [
      {
        label: 'Кадр (JS)',
        value: `${ms(avg)}, макс ${ms(p.workMax)}`,
        hint: 'Время цикла сцены на процессоре: камера, срез стен, курсор, отправка кадра. Работа видеокарты сюда не входит',
      },
      {
        label: 'Отрисовка',
        value: `${num(p.calls)} вызовов`,
        hint: 'Вызовы отрисовки за кадр по всем проходам: тени, сцена, обводка',
      },
      { label: 'Треугольники', value: `${num(p.triangles)}, линий ${num(p.lines)}` },
      {
        label: 'В памяти',
        value: `геом. ${info.memory.geometries}, текст. ${info.memory.textures}, шейд. ${info.programs?.length ?? 0}`,
      },
      { label: 'Сборка сцены', value: ms(p.buildMs), hint: 'Последняя полная сборка из документа (без загрузки моделей)' },
      {
        label: 'Пересборка стен',
        value: p.wallRebuilds ? `${ms(p.wallsMs)} ×${p.wallRebuilds}` : '—',
        hint: 'Режим «Высота стен с обрезкой»: пересборка при повороте камеры, последняя и сколько всего',
      },
      {
        label: 'Тени',
        value: `пересчётов ${num(p.shadowUpdates)}`,
        hint: 'Карта теней пересчитывается только при изменении сцены: сборка, пересборка стен, догрузка модели',
      },
      { label: 'Холст', value: `${canvas.width}×${canvas.height}, ×${window.devicePixelRatio}` },
    ]
    p.frames = 0
    p.workSum = 0
    p.workMax = 0
    return lines
  }

  /** стены: холст минус комнаты и проёмы, выдавленные на высоту этажа (или срезанные) */
  private buildWalls(doc: ProjectDoc, { floor, height, group, segments, masses, skin, wallMat, edgeMat }: FloorWalls) {
    disposeTree(group)
    group.clear()
    const extrude = (polys: PolygonWithHoles[], to: number) => {
      for (const poly of polys) {
        const s = shape(poly[0])
        for (const hole of poly.slice(1)) s.holes.push(new THREE.Path(hole.map(toShapePoint)))
        addPrism(group, s, 0, to, wallMat, null, skin)
      }
    }
    // контур стен рисуется отдельно (wallLines): рёбра призм дали бы швы у перемычек и подоконников
    let fullPolys: PolygonWithHoles[]
    let lowPolys: PolygonWithHoles[] = []
    let farEdges: Set<number> | null = null
    if (this.cutaway) {
      const cut = cutawayWalls(doc, floor, this.viewDir(), { segments, masses })
      fullPolys = cut.full
      lowPolys = cut.low
      farEdges = cut.farEdges
    } else {
      fullPolys = wallPolygons(doc, floor)
    }
    // фасад дробится по участкам: материал наружной грани у каждой комнаты за ней свой
    const corners = skin ? segments.flatMap((s) => s.quad) : []
    extrude(corners.length ? densifyRings(fullPolys, corners) : fullPolys, height)
    extrude(corners.length ? densifyRings(lowPolys, corners) : lowPolys, CUTAWAY_HEIGHT)
    const fullOpenings: WallOpening[] = []
    const lowOpenings: WallOpening[] = []
    const outline = outlineOf(doc, floor)
    /** проём в дальней наружной стене — остаётся целиком; остальные срезаются вместе со стеной */
    const isFull = (door: Door) => {
      if (!farEdges) return true
      if (!outline || door.b.roomId !== outline.id) return false
      const i = edgeIndex(outline, door.b.v1, door.b.v2)
      return farEdges.has(i >= 0 ? i : edgeIndex(outline, door.b.v2, door.b.v1))
    }
    // проёмы вырезаны на всю высоту — возвращаем перемычку над ними и подоконную часть окон
    const glassMat = new THREE.MeshStandardMaterial({
      color: tokenColor('--scene-glass'),
      transparent: true,
      opacity: 0.35,
      roughness: 0.1,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
    for (const door of doc.doors) {
      if (door.floor !== floor) continue
      const g = doorGeometry(doc, door, 0)
      if (!g) continue
      const full = isFull(door)
      const openings = full ? fullOpenings : lowOpenings
      openings.push({ quad: g.quad, sill: door.sill, head: door.sill + door.height })
      const bands = openingBands(door, full ? height : CUTAWAY_HEIGHT)
      for (const band of [bands.below, full ? bands.above : null]) {
        if (band) addPrism(group, shape(g.quad), band[0], band[1], wallMat, null, skin)
      }
      if (door.kind === 'window' && full) {
        // стекло — тонкая пластина по середине толщины стены
        const m0 = lerp(g.quad[0], g.quad[3], 0.5)
        const m1 = lerp(g.quad[1], g.quad[2], 0.5)
        const n = mul(norm(perp(sub(m1, m0))), 0.01)
        const pane = [add(m0, n), add(m1, n), sub(m1, n), sub(m0, n)]
        const top = Math.min(height, door.sill + door.height)
        addPrism(group, shape(pane), door.sill, top, glassMat, null)
      }
    }
    const lines = [
      ...wallLines(fullPolys, height, fullOpenings),
      ...(lowPolys.length ? wallLines(lowPolys, CUTAWAY_HEIGHT, lowOpenings) : []),
    ]
    if (lines.length) group.add(lineSegments(lines, edgeMat))
  }

  private async buildItems(doc: ProjectDoc, floor: number, group: THREE.Group, token: number) {
    // модели грузятся параллельно; каждая встаёт на место, как только загрузилась
    const items = doc.items.filter((item) => item.floor === floor)
    await Promise.all(items.map((item) => this.buildItem(item, group, token)))
  }

  private async buildItem(item: Item, group: THREE.Group, token: number) {
    const e = catalogEntry(item.type)
    const holder = new THREE.Group()
    holder.userData.itemId = item.id
    // подвесные приборы — на своей высоте от пола
    holder.position.set(item.x, SLAB + item.elevation, item.y)
    holder.rotation.y = (-item.rotation * Math.PI) / 180
    const file = item.installation && e.modelInstallation ? e.modelInstallation : e.model
    const model = file ? await loadModel(file, MODEL_ROTATION[file] ?? 0) : null
    if (token !== this.buildToken) return
    if (model) {
      const m = model.clone()
      m.scale.copy(fitScale(model, item.width, item.depth, item.height))
      holder.add(m)
    } else {
      // точки подключения и приборы без модели — цветной блок
      const h = item.height
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(item.width, h, item.depth),
        new THREE.MeshStandardMaterial({ color: tokenColor(e.colorToken) }),
      )
      box.position.y = h / 2
      holder.add(box)
    }
    group.add(holder)
    this.invalidateShadows()
    this.itemHolders.set(item.id, holder)
    // модель догрузилась после выбора — обводка ставится сейчас
    if (this.selectedItem === item.id) this.applySelection()
  }

  private buildPipes(doc: ProjectDoc, floors: number[]) {
    const visible = new Set(floors)
    for (const pipe of doc.pipes) {
      const ends = pipeEnds(doc, pipe)
      const runFloor = pipeRunFloor(doc, pipe)
      if (!ends || runFloor === null || !visible.has(ends.from.floor) || !visible.has(ends.to.floor)) continue
      const runY = floorElevation(doc, runFloor) + SLAB + 0.03
      // трубы одного прибора идут рядком: параллельный сдвиг трассы, на поворотах вложены друг в друга
      const offset = { cold: -PIPE_SPACING, hot: 0, recirc: PIPE_SPACING }[pipe.kind]
      const radius = pipeRadius(doc, pipe)
      const path = offsetPolyline(pipePath(doc, pipe), offset)
      const pts: THREE.Vector3[] = []
      const fromY = floorElevation(doc, ends.from.floor) + ends.from.heightCm / 100
      const toY = floorElevation(doc, ends.to.floor) + ends.to.heightCm / 100
      const at = (p: Vec2, y: number) => new THREE.Vector3(p.x, y, p.y)
      pts.push(at(path[0], fromY), at(path[0], runY))
      for (const p of path.slice(1, -1)) pts.push(at(p, runY))
      pts.push(at(path[path.length - 1], runY), at(path[path.length - 1], toY))
      const mat = new THREE.MeshStandardMaterial({ color: tokenColor(WATER_KIND_COLOR[pipe.kind]), roughness: 0.4 })
      this.pipeMats.push({ from: pipe.from, to: pipe.to, mat })
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1]
        const b = pts[i]
        const len = a.distanceTo(b)
        if (len < 1e-4) continue
        const cyl = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, 10), mat)
        // клик по трубе выбирает её прибор (у подводки — потребитель, у выхода коллектора — коллектор)
        cyl.userData.itemId = pipe.from
        cyl.position.copy(a).add(b).multiplyScalar(0.5)
        cyl.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize())
        this.content.add(cyl)
      }
      // колена на изгибах: закрывают стык двух цилиндров
      for (let i = 1; i < pts.length - 1; i++) {
        const elbow = new THREE.Mesh(new THREE.SphereGeometry(radius, 10, 8), mat)
        elbow.userData.itemId = pipe.from
        elbow.position.copy(pts[i])
        this.content.add(elbow)
      }
    }
  }

  /** камера на весь этаж */
  frame(doc: ProjectDoc, floor: number) {
    const rooms = roomsOnFloor(doc, floor)
    if (!rooms.length) return
    this.framed = true
    const b = bbox(rooms.flatMap((r) => r.vertices))
    const cx = (b.minX + b.maxX) / 2
    const cz = (b.minY + b.maxY) / 2
    const r = Math.max(b.maxX - b.minX, b.maxY - b.minY, 3)
    const y = floorElevation(doc, floor)
    this.controls.target.set(cx, y, cz)
    this.camera.position.set(cx + r * 0.5, y + r * 1.3, cz + r * 1.2)
  }

  dispose() {
    cancelAnimationFrame(this.raf)
    window.removeEventListener('keydown', this.onKeyDown)
    window.removeEventListener('keyup', this.onKeyUp)
    window.removeEventListener('blur', this.onBlur)
    const el = this.renderer.domElement
    el.removeEventListener('pointerdown', this.onPointerDown)
    el.removeEventListener('pointerup', this.onPointerUp)
    el.removeEventListener('pointermove', this.onPointerMove)
    this.outline.dispose()
    this.composer.dispose()
    this.ro.disconnect()
    this.controls.dispose()
    disposeTree(this.scene)
    this.releaseKept()
    this.renderer.dispose()
    this.renderer.domElement.remove()
  }
}

/**
 * Материал грани стены по её положению в плане: c — середина грани, dir — её направление.
 * null — грань без материала (торцы проёмов, стены без материала).
 */
type WallSkin = (c: Vec2, dir: Vec2) => THREE.Material | null

/** грань лежит на ребре, если до него меньше этого, м */
const ON_EDGE = 0.01

/**
 * Материалы стен этажа. Грань стены берёт материал ребра помещения или холста, на котором лежит;
 * остальные грани (откосы проёмов, грани массивов и стыков) — материал куска стены, в котором лежат.
 */
function wallSkin(
  doc: ProjectDoc,
  floor: number,
  segments: WallSegment[],
  masses: WallMass[],
): { skin: WallSkin; materials: THREE.Material[] } | null {
  const mats = new Map<string, THREE.Material>()
  const materialOf = (key: string | undefined): THREE.Material | null => {
    const m = findMaterial(key)
    if (!m?.surfaces.includes('wall')) return null
    let mat = mats.get(m.key)
    if (!mat) mats.set(m.key, (mat = surfaceMaterial(m, { roughness: 0.85 })))
    return mat
  }
  // все рёбра помещений: грань на ребре берёт материал этой стороны стены (или никакого),
  // а не соседней — у перегородки стороны красятся раздельно; торцы уступов — по соседним рёбрам комнаты
  const own = edgeMaterials(doc, floor, segments, masses)
  const edges: { a: Vec2; b: Vec2; dir: Vec2; mat: THREE.Material | null }[] = []
  for (const room of roomsOnFloor(doc, floor)) {
    if (room.kind !== 'room') continue
    const n = room.vertices.length
    for (let i = 0; i < n; i++) {
      const a = room.vertices[i]
      const b = room.vertices[(i + 1) % n]
      const key = wallEdgeKey({ roomId: room.id, v1: a.id, v2: b.id })
      edges.push({ a, b, dir: norm(sub(b, a)), mat: materialOf(own.get(key)) })
    }
  }
  if (!edges.some((e) => e.mat)) return null
  // материал каждого куска считается один раз, а не на каждый треугольник
  const pieces = wallPieces(doc, segments, masses)
  const skin: WallSkin = (c, dir) => {
    const on = edges.find((e) => Math.abs(cross(dir, e.dir)) < 0.05 && closestOnSegment(c, e.a, e.b).dist < ON_EDGE)
    // грани не на рёбрах помещений (фасад снаружи, откосы, грани массивов) — по куску стены
    return on ? on.mat : materialOf(pieceMaterialAt(pieces, c, ON_EDGE))
  }
  // материалы всех кусков создаются сразу: кэш не пополняется при пересборках
  for (const piece of pieces) materialOf(piece.material)
  return { skin, materials: [...mats.values()] }
}

/**
 * UV стен в метрах: u — вдоль грани, v — высота над полом этажа (base — низ призмы),
 * чтобы кладка над проёмом продолжала кладку стены.
 */
function wallUV(base: number): THREE.UVGenerator {
  return {
    generateTopUV: (_g, v, a, b, c) => [a, b, c].map((i) => new THREE.Vector2(v[i * 3], v[i * 3 + 1])),
    generateSideWallUV: (_g, v, a, b, c, d) => {
      const dx = v[b * 3] - v[a * 3]
      const dy = v[b * 3 + 1] - v[a * 3 + 1]
      const l = Math.hypot(dx, dy) || 1
      return [a, b, c, d].map((i) => new THREE.Vector2((v[i * 3] * dx + v[i * 3 + 1] * dy) / l, v[i * 3 + 2] + base))
    },
  }
}

/**
 * Раскладка боковых треугольников выдавленной фигуры по материалам: индекс 0 — base
 * (верх, низ и грани без материала), дальше — материалы стен. Геометрия ещё не повёрнута:
 * фигура в (x, −y плана), высота по z.
 */
function skinSides(geo: THREE.ExtrudeGeometry, base: THREE.Material, skin: WallSkin): THREE.Material | THREE.Material[] {
  const sides = geo.groups.find((g) => g.materialIndex === 1)
  if (!sides) return base
  const pos = geo.getAttribute('position')
  const mats: THREE.Material[] = [base]
  const caps = geo.groups.filter((g) => g.materialIndex === 0)
  geo.clearGroups()
  for (const g of caps) geo.addGroup(g.start, g.count, 0)
  const end = sides.start + sides.count
  let runStart = sides.start
  let runMat = -1
  for (let t = sides.start; t < end; t += 3) {
    const p = [0, 1, 2].map((k) => ({ x: pos.getX(t + k), y: -pos.getY(t + k) }))
    // направление грани — самая длинная горизонтальная сторона треугольника
    let a = p[0]
    let b = p[1]
    for (const [i, j] of [
      [1, 2],
      [0, 2],
    ]) {
      if (dist(p[i], p[j]) > dist(a, b)) [a, b] = [p[i], p[j]]
    }
    let mi = 0
    if (dist(a, b) > 1e-6) {
      const m = skin(lerp(a, b, 0.5), norm(sub(b, a)))
      if (m) {
        mi = mats.indexOf(m)
        if (mi < 0) mi = mats.push(m) - 1
      }
    }
    if (mi !== runMat) {
      if (runMat >= 0) geo.addGroup(runStart, t - runStart, runMat)
      runStart = t
      runMat = mi
    }
  }
  if (runMat >= 0) geo.addGroup(runStart, end - runStart, runMat)
  return mats.length > 1 ? mats : base
}

/** вертикальная призма по контуру в плане: от высоты from до to над полом этажа */
function addPrism(
  group: THREE.Group,
  s: THREE.Shape,
  from: number,
  to: number,
  material: THREE.Material,
  edgeMaterial: THREE.LineBasicMaterial | null,
  skin: WallSkin | null = null,
) {
  if (to - from < 1e-4) return
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: to - from,
    bevelEnabled: false,
    ...(skin ? { UVGenerator: wallUV(from) } : {}),
  })
  const meshMaterial = skin ? skinSides(geo, material, skin) : material
  geo.rotateX(-Math.PI / 2)
  geo.translate(0, from, 0)
  const mesh = new THREE.Mesh(geo, meshMaterial)
  mesh.castShadow = material.transparent !== true
  mesh.receiveShadow = true
  group.add(mesh)
  if (edgeMaterial) group.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 30), edgeMaterial))
}

/** линии контура стен одним набором отрезков; план (x, y) → three.js (x, высота, y) */
function lineSegments(lines: WallLine[], material: THREE.LineBasicMaterial): THREE.LineSegments {
  const pos = new Float32Array(lines.length * 6)
  lines.forEach((l, i) => pos.set([l.a.x, l.y0, l.a.y, l.b.x, l.y1, l.b.y], i * 6))
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  return new THREE.LineSegments(geo, material)
}

/** Y плана инвертируем, чтобы после поворота вокруг X получить (x, h, y) без зеркала */
const toShapePoint = (p: Vec2) => new THREE.Vector2(p.x, -p.y)
const shape = (pts: Vec2[]) => new THREE.Shape(pts.map(toShapePoint))

/** геометрия и материалы поддерева; общие материалы (userData.keep) освобождает releaseKept */
function disposeTree(root: THREE.Object3D) {
  const free = (m: THREE.Material) => {
    if (!m.userData.keep) m.dispose()
  }
  root.traverse((o) => {
    if ((o instanceof THREE.Mesh || o instanceof THREE.LineSegments) && !o.userData.shared) {
      o.geometry.dispose()
      const m = o.material
      if (Array.isArray(m)) m.forEach(free)
      else free(m)
    }
  })
}
