// 3D-просмотр: строится целиком из документа. Порт SecondCamera + ContourMeshGenerator.
// План (x, y) с осью Y вниз переводится в three.js как (x, высота, y).

import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { catalogEntry, MODEL_ROTATION, WATER_KIND_COLOR } from '../core/catalog'
import { bbox } from '../core/geometry/polygon'
import { doorGeometry, edgeIndex } from '../core/geometry/doors'
import { openingBands } from '../core/geometry/openings'
import { offsetPolyline } from '../core/geometry/polyline'
import { add, lerp, mul, norm, perp, sub } from '../core/geometry/vec'
import { cutawayWalls, farOutlineEdges, wallPolygons, type PolygonWithHoles } from '../core/geometry/walls'
import type { Door, Item, ProjectDoc, Vec2 } from '../core/model'
import { pipeEnds, pipePath, pipeRunFloor } from '../core/pipes/routing'
import { floorElevation, outlineOf, roomsOnFloor } from '../core/queries'
import { readToken } from '../ui/tokens'
import { fitScale, loadModel } from './models'

export interface BuildOptions {
  floor: number
  onlyCurrentFloor: boolean
  /** «Высота стен с обрезкой»: высокие только дальние от камеры наружные стены */
  cutaway: boolean
}

/** цвет из токена style.css (материалам three.js var() недоступен) */
const tokenColor = (name: string) => new THREE.Color(readToken(name))
const PIPE_RADIUS = 0.02
const SLAB = 0.02
/** высота обрезанных стен в режиме «Высота стен с обрезкой», м */
const CUTAWAY_HEIGHT = 0.3

/** стены этажа — своя группа, чтобы при повороте камеры пересобирать только их */
interface FloorWalls {
  floor: number
  height: number
  group: THREE.Group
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
  private floorWalls: FloorWalls[] = []
  /** набор дальних рёбер, по которому построены стены; меняется — стены пересобираются */
  private cutawaySig = ''
  private viewChanged = false

  constructor(private host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true })
    this.renderer.setPixelRatio(window.devicePixelRatio)
    this.renderer.shadowMap.enabled = true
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

    this.ro = new ResizeObserver(() => this.resize())
    this.ro.observe(host)
    this.resize()
    const loop = () => {
      this.controls.update()
      if (this.viewChanged) {
        this.viewChanged = false
        this.updateCutaway()
      }
      this.renderer.render(this.scene, this.camera)
      this.raf = requestAnimationFrame(loop)
    }
    loop()
  }

  private resize() {
    const w = this.host.clientWidth || 1
    const h = this.host.clientHeight || 1
    this.renderer.setSize(w, h)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
  }

  build(doc: ProjectDoc, opts: BuildOptions) {
    const token = ++this.buildToken
    disposeTree(this.content)
    this.content.clear()
    this.doc = doc
    this.cutaway = opts.cutaway
    this.floorWalls = []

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

    if (!this.framed) this.frame(doc, opts.floor)
    for (const w of this.floorWalls) this.buildWalls(doc, w)
  }

  private buildFloor(doc: ProjectDoc, floor: number, height: number, group: THREE.Group) {
    const rooms = roomsOnFloor(doc, floor)
    // плита под всем холстом (закрывает пол в проёмах), сверху — полы помещений цветом комнаты
    for (const room of rooms) {
      const isOutline = room.kind === 'outline'
      const geo = new THREE.ShapeGeometry(shape(room.vertices))
      geo.rotateX(-Math.PI / 2)
      const mesh = new THREE.Mesh(
        geo,
        new THREE.MeshStandardMaterial({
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
    this.floorWalls.push({ floor, height, group: walls })
  }

  /** горизонтальное направление взгляда камеры в координатах плана */
  private viewDir(): Vec2 {
    const d = this.controls.target.clone().sub(this.camera.position)
    return { x: d.x, y: d.z }
  }

  private farSignature(): string {
    if (!this.doc) return ''
    const dir = this.viewDir()
    return this.floorWalls.map((w) => [...farOutlineEdges(this.doc!, w.floor, dir)].join(',')).join('|')
  }

  /** камера повернулась: стены пересобираются, только если сменился набор дальних стен */
  private updateCutaway() {
    if (!this.cutaway || !this.doc) return
    const sig = this.farSignature()
    if (sig === this.cutawaySig) return
    this.cutawaySig = sig
    for (const w of this.floorWalls) this.buildWalls(this.doc, w)
  }

  /** стены: холст минус комнаты и проёмы, выдавленные на высоту этажа (или срезанные) */
  private buildWalls(doc: ProjectDoc, { floor, height, group }: FloorWalls) {
    disposeTree(group)
    group.clear()
    const wallMat = new THREE.MeshStandardMaterial({ color: tokenColor('--scene-wall'), roughness: 0.85 })
    const edgeMat = new THREE.LineBasicMaterial({ color: tokenColor('--scene-edge') })
    const extrude = (polys: PolygonWithHoles[], to: number) => {
      for (const poly of polys) {
        const s = shape(poly[0])
        for (const hole of poly.slice(1)) s.holes.push(new THREE.Path(hole.map(toShapePoint)))
        addPrism(group, s, 0, to, wallMat, edgeMat)
      }
    }
    let farEdges: Set<number> | null = null
    if (this.cutaway) {
      const cut = cutawayWalls(doc, floor, this.viewDir())
      extrude(cut.full, height)
      extrude(cut.low, CUTAWAY_HEIGHT)
      farEdges = cut.farEdges
    } else {
      extrude(wallPolygons(doc, floor), height)
    }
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
      const bands = openingBands(door, full ? height : CUTAWAY_HEIGHT)
      for (const band of [bands.below, full ? bands.above : null]) {
        if (band) addPrism(group, shape(g.quad), band[0], band[1], wallMat, edgeMat)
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
  }

  private async buildItems(doc: ProjectDoc, floor: number, group: THREE.Group, token: number) {
    // модели грузятся параллельно; каждая встаёт на место, как только загрузилась
    const items = doc.items.filter((item) => item.floor === floor)
    await Promise.all(items.map((item) => this.buildItem(item, group, token)))
  }

  private async buildItem(item: Item, group: THREE.Group, token: number) {
    const e = catalogEntry(item.type)
    const holder = new THREE.Group()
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
  }

  private buildPipes(doc: ProjectDoc, floors: number[]) {
    const visible = new Set(floors)
    for (const pipe of doc.pipes) {
      const ends = pipeEnds(doc, pipe)
      const runFloor = pipeRunFloor(doc, pipe)
      if (!ends || runFloor === null || !visible.has(ends.from.floor) || !visible.has(ends.to.floor)) continue
      const runY = floorElevation(doc, runFloor) + SLAB + 0.03
      // трубы одного прибора идут рядком: параллельный сдвиг трассы, на поворотах вложены друг в друга
      const offset = { cold: -0.04, hot: 0, recirc: 0.04 }[pipe.kind]
      const path = offsetPolyline(pipePath(doc, pipe), offset)
      const pts: THREE.Vector3[] = []
      const fromY = floorElevation(doc, ends.from.floor) + ends.from.heightCm / 100
      const toY = floorElevation(doc, ends.to.floor) + ends.to.heightCm / 100
      const at = (p: Vec2, y: number) => new THREE.Vector3(p.x, y, p.y)
      pts.push(at(path[0], fromY), at(path[0], runY))
      for (const p of path.slice(1, -1)) pts.push(at(p, runY))
      pts.push(at(path[path.length - 1], runY), at(path[path.length - 1], toY))
      const mat = new THREE.MeshStandardMaterial({ color: tokenColor(WATER_KIND_COLOR[pipe.kind]), roughness: 0.4 })
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1]
        const b = pts[i]
        const len = a.distanceTo(b)
        if (len < 1e-4) continue
        const cyl = new THREE.Mesh(new THREE.CylinderGeometry(PIPE_RADIUS, PIPE_RADIUS, len, 10), mat)
        cyl.position.copy(a).add(b).multiplyScalar(0.5)
        cyl.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize())
        this.content.add(cyl)
      }
      // колена на изгибах: закрывают стык двух цилиндров
      for (let i = 1; i < pts.length - 1; i++) {
        const elbow = new THREE.Mesh(new THREE.SphereGeometry(PIPE_RADIUS, 10, 8), mat)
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
    this.ro.disconnect()
    this.controls.dispose()
    disposeTree(this.scene)
    this.renderer.dispose()
    this.renderer.domElement.remove()
  }
}

/** вертикальная призма по контуру в плане: от высоты from до to над полом этажа */
function addPrism(
  group: THREE.Group,
  s: THREE.Shape,
  from: number,
  to: number,
  material: THREE.Material,
  edgeMaterial: THREE.LineBasicMaterial | null,
) {
  if (to - from < 1e-4) return
  const geo = new THREE.ExtrudeGeometry(s, { depth: to - from, bevelEnabled: false })
  geo.rotateX(-Math.PI / 2)
  geo.translate(0, from, 0)
  const mesh = new THREE.Mesh(geo, material)
  mesh.castShadow = material.transparent !== true
  mesh.receiveShadow = true
  group.add(mesh)
  if (edgeMaterial) group.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 30), edgeMaterial))
}

/** Y плана инвертируем, чтобы после поворота вокруг X получить (x, h, y) без зеркала */
const toShapePoint = (p: Vec2) => new THREE.Vector2(p.x, -p.y)
const shape = (pts: Vec2[]) => new THREE.Shape(pts.map(toShapePoint))

function disposeTree(root: THREE.Object3D) {
  root.traverse((o) => {
    if ((o instanceof THREE.Mesh || o instanceof THREE.LineSegments) && !o.userData.shared) {
      o.geometry.dispose()
      const m = o.material
      if (Array.isArray(m)) m.forEach((x) => x.dispose())
      else m.dispose()
    }
  })
}
