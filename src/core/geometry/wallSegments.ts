import polygonClipping, { type Polygon as ClipPolygon } from 'polygon-clipping'
import type { EdgeRef, ProjectDoc, Vec2 } from '../model'
import { findRoom, roomsOnFloor } from '../queries'
import { edgeKey, setWallMaterialKey, wallMaterialOf } from '../roomMaterials'
import { edgeRefAt, MAX_WALL_THICKNESS } from './doors'
import { area, bbox, outwardNormal, pointInPolygon } from './polygon'
import { add, closestOnSegment, cross, dist, dot, lerp, mul, norm, sub } from './vec'
import { wallMultiPolygon, type PolygonWithHoles } from './walls'

/**
 * Участок стены: ребро помещения и ребро напротив него через толщину стены
 * (соседнее помещение или холст), на их общем отрезке.
 * Основа для материалов стен, а дальше — для теплопотерь: длина, толщина, наружная ли стена.
 */
export interface WallSegment {
  /** ребро помещения */
  a: EdgeRef
  /** ребро напротив: соседнего помещения или холста */
  b: EdgeRef
  /** полоса стены: начало и конец общего отрезка на ребре a, затем их проекции на ребро b */
  quad: Vec2[]
  /** толщина стены, м */
  thickness: number
  /** длина общего отрезка, м */
  length: number
  /** стена между помещением и холстом — наружная */
  exterior: boolean
}

/** рёбра параллельны, если синус угла между ними меньше этого */
const PARALLEL_SIN = 0.05
/** нормали рёбер напротив друг друга: |cos| не меньше этого */
const FACING_COS = 0.9

/** все участки стен этажа; пара помещений встречается один раз */
export function wallSegments(doc: ProjectDoc, floor: number): WallSegment[] {
  const all = roomsOnFloor(doc, floor).filter((r) => r.vertices.length >= 3)
  const rooms = all.filter((r) => r.kind === 'room')
  const out: WallSegment[] = []
  rooms.forEach((room, ri) => {
    const n = room.vertices.length
    for (let i = 0; i < n; i++) {
      const a1 = room.vertices[i]
      const a2 = room.vertices[(i + 1) % n]
      const la = dist(a1, a2)
      if (la < 1e-6) continue
      const along = norm(sub(a2, a1))
      const normal = outwardNormal(room.vertices, i)
      for (const other of all) {
        if (other === room || (other.kind === 'room' && rooms.indexOf(other) < ri)) continue
        const m = other.vertices.length
        for (let j = 0; j < m; j++) {
          const b1 = other.vertices[j]
          const b2 = other.vertices[(j + 1) % m]
          if (Math.abs(cross(along, norm(sub(b2, b1)))) > PARALLEL_SIN) continue
          // ребро b смотрит навстречу: у помещения наружная нормаль против нашей, у холста — по ней
          const nb = outwardNormal(other.vertices, j)
          const facing = other.kind === 'outline' ? dot(nb, normal) : -dot(nb, normal)
          if (facing < FACING_COS) continue
          const offset = (dot(sub(b1, a1), normal) + dot(sub(b2, a1), normal)) / 2
          if (offset <= 1e-6 || offset > MAX_WALL_THICKNESS) continue
          const s1 = dot(sub(b1, a1), along)
          const s2 = dot(sub(b2, a1), along)
          const lo = Math.max(0, Math.min(s1, s2))
          const hi = Math.min(la, Math.max(s1, s2))
          if (hi - lo <= 1e-6) continue
          const pLo = add(a1, mul(along, lo))
          const pHi = add(a1, mul(along, hi))
          const across = mul(normal, offset)
          const quad = [pLo, pHi, add(pHi, across), add(pLo, across)]
          // между рёбрами не должно быть третьего помещения
          const middle = lerp(lerp(pLo, pHi, 0.5), add(lerp(pLo, pHi, 0.5), across), 0.5)
          if (rooms.some((r) => r !== room && r !== other && pointInPolygon(middle, r.vertices))) continue
          out.push({
            a: edgeRefAt(room, i),
            b: edgeRefAt(other, j),
            quad,
            thickness: offset,
            length: hi - lo,
            exterior: other.kind === 'outline',
          })
        }
      }
    }
  })
  return out
}

/** материал стены со стороны ребра помещения */
export const edgeMaterial = (doc: ProjectDoc, e: EdgeRef): string | undefined => {
  const room = findRoom(doc, e.roomId)
  return room ? wallMaterialOf(room, e.v1, e.v2) : undefined
}

/** материал участка: с его стороны помещения, иначе с другой стороны */
export const segmentMaterial = (doc: ProjectDoc, seg: WallSegment): string | undefined =>
  edgeMaterial(doc, seg.a) ?? edgeMaterial(doc, seg.b)

// ─── Массивы: всё, что в стенах осталось вне участков ─────────────────────

/**
 * Кусок стены вне участков: угол, Т-стык, толстый массив (дальше MAX_WALL_THICKNESS до ребра напротив).
 * edges — рёбра помещений и холста, на которых лежит его граница, lengths — длина этой границы на каждом.
 * У внутреннего стыка рёбер нет: он окрашивается по соседним стенам.
 */
export interface WallMass {
  polygon: PolygonWithHoles
  edges: EdgeRef[]
  lengths: number[]
}

/** обрезки от неточной стыковки полос отбрасываем: меньше этой площади, м² … */
const MASS_MIN_AREA = 1e-4
/** … или тоньше этого (площадь / периметр), м */
const MASS_MIN_THICKNESS = 0.005
/** граница куска лежит на ребре: расстояние меньше этого, м */
const ON_EDGE = 0.01

const ringOf = (pts: Vec2[]): [number, number][] => pts.map((p) => [p.x, p.y])
const fromRing = (ring: [number, number][]): Vec2[] => {
  const pts = ring.map(([x, y]) => ({ x, y }))
  const first = pts[0]
  const last = pts[pts.length - 1]
  if (pts.length > 1 && first.x === last.x && first.y === last.y) pts.pop()
  return pts
}

const ringPerimeter = (pts: Vec2[]) => pts.reduce((s, p, i) => s + dist(p, pts[(i + 1) % pts.length]), 0)

/** длина общего отрезка a–b с ребром e1–e2, если a–b лежит на нём; иначе 0 */
function overlapOnEdge(a: Vec2, b: Vec2, e1: Vec2, e2: Vec2): number {
  const le = dist(e1, e2)
  if (le < 1e-9 || dist(a, b) < 1e-9) return 0
  const along = norm(sub(e2, e1))
  if (Math.abs(cross(along, norm(sub(b, a)))) > PARALLEL_SIN) return 0
  const n = { x: -along.y, y: along.x }
  if (Math.abs(dot(sub(a, e1), n)) > ON_EDGE || Math.abs(dot(sub(b, e1), n)) > ON_EDGE) return 0
  const s1 = dot(sub(a, e1), along)
  const s2 = dot(sub(b, e1), along)
  return Math.max(0, Math.min(le, Math.max(s1, s2)) - Math.max(0, Math.min(s1, s2)))
}

/** куски стен вне участков; segments — уже посчитанные участки этого этажа */
export function wallMasses(doc: ProjectDoc, floor: number, segments = wallSegments(doc, floor)): WallMass[] {
  const walls = wallMultiPolygon(doc, floor)
  if (!walls.length) return []
  const quads: ClipPolygon[] = segments.map((s) => [ringOf(s.quad)])
  const rest = quads.length ? polygonClipping.difference(walls, ...quads) : walls
  const all = roomsOnFloor(doc, floor).filter((r) => r.vertices.length >= 3)
  const out: WallMass[] = []
  for (const poly of rest) {
    const polygon = poly.map(fromRing)
    const outer = polygon[0]
    const a = area(outer) - polygon.slice(1).reduce((s, h) => s + area(h), 0)
    if (a < MASS_MIN_AREA || a / ringPerimeter(outer) < MASS_MIN_THICKNESS) continue
    const found = new Map<string, { ref: EdgeRef; length: number }>()
    for (const ring of polygon) {
      for (let k = 0; k < ring.length; k++) {
        const p = ring[k]
        const q = ring[(k + 1) % ring.length]
        for (const room of all) {
          const n = room.vertices.length
          for (let i = 0; i < n; i++) {
            const len = overlapOnEdge(p, q, room.vertices[i], room.vertices[(i + 1) % n])
            if (len <= ON_EDGE) continue
            const ref = edgeRefAt(room, i)
            const key = refKey(ref)
            const prev = found.get(key)
            found.set(key, { ref, length: (prev?.length ?? 0) + len })
          }
        }
      }
    }
    const edges = [...found.values()]
    out.push({ polygon, edges: edges.map((e) => e.ref), lengths: edges.map((e) => e.length) })
  }
  return out
}

/** материал, занимающий большую часть длины; нет ни одного — undefined */
function majority(entries: [string | undefined, number][]): string | undefined {
  const sum = new Map<string, number>()
  for (const [m, w] of entries) if (m) sum.set(m, (sum.get(m) ?? 0) + w)
  let best: string | undefined
  let bestW = 0
  for (const [m, w] of sum) {
    if (w > bestW) {
      best = m
      bestW = w
    }
  }
  return best
}

function distToRings(p: Vec2, polygon: PolygonWithHoles): number {
  if (insidePolygon(p, polygon)) return 0
  let best = Infinity
  for (const ring of polygon) {
    for (let i = 0; i < ring.length; i++) best = Math.min(best, closestOnSegment(p, ring[i], ring[(i + 1) % ring.length]).dist)
  }
  return best
}

const insidePolygon = (p: Vec2, polygon: PolygonWithHoles): boolean =>
  pointInPolygon(p, polygon[0]) && !polygon.slice(1).some((h) => pointInPolygon(p, h))

/** куски касаются: какая-нибудь вершина одного ближе 1 мм к другому */
function touches(quad: Vec2[], polygon: PolygonWithHoles): boolean {
  const TOUCH = 0.001
  return (
    quad.some((p) => distToRings(p, polygon) < TOUCH) ||
    polygon.some((ring) => ring.some((p) => distToRings(p, [quad]) < TOUCH))
  )
}

/**
 * Что рисовать на куске: материал его рёбер (по большинству длины), а если своих нет —
 * материал примыкающих участков. Так угол фасада и Т-стык окрашиваются сами.
 */
export function massMaterial(doc: ProjectDoc, mass: WallMass, segments: WallSegment[]): string | undefined {
  const own = majority(mass.edges.map((e, i) => [edgeMaterial(doc, e), mass.lengths[i]]))
  if (own) return own
  return majority(
    segments.filter((s) => touches(s.quad, mass.polygon)).map((s) => [segmentMaterial(doc, s), s.length]),
  )
}

// ─── Сторона стены под курсором ───────────────────────────────────────────

const refKey = (e: EdgeRef) => `${e.roomId}|${edgeKey(e.v1, e.v2)}`

/** сторона стены: ребро помещения и полоса стены у него (для подсветки и заливки) */
export interface WallSide {
  edge: EdgeRef
  polygon: Vec2[]
}

/**
 * Стороны участка: у наружной стены одна — со стороны помещения, на всю толщину;
 * у перегородки две — каждой комнате своя половина толщины.
 */
export function segmentSides(seg: WallSegment): WallSide[] {
  const [a0, a1, b1, b0] = seg.quad
  if (seg.exterior) return [{ edge: seg.a, polygon: seg.quad }]
  const m0 = lerp(a0, b0, 0.5)
  const m1 = lerp(a1, b1, 0.5)
  return [
    { edge: seg.a, polygon: [a0, a1, m1, m0] },
    { edge: seg.b, polygon: [m0, m1, b1, b0] },
  ]
}

export interface WallSideHit {
  /** ребро помещения, которое получит материал */
  edge: EdgeRef
  /** что подсветить под кистью: полосы этой стороны стены и массивы с этой гранью */
  polygons: PolygonWithHoles[]
}

/** кусок стены под точкой: попадание внутрь важнее близости, иначе ближайший в пределах допуска */
function pieceAt(
  p: Vec2,
  segments: WallSegment[],
  masses: WallMass[],
  tolerance: number,
): { seg: WallSegment } | { mass: WallMass } | null {
  let found: { seg: WallSegment } | { mass: WallMass } | null = null
  let foundDist = Infinity
  const consider = (d: number, piece: { seg: WallSegment } | { mass: WallMass }) => {
    if (d <= tolerance && d < foundDist) {
      found = piece
      foundDist = d
    }
  }
  for (const seg of segments) consider(distToRings(p, [seg.quad]), { seg })
  for (const mass of masses) consider(distToRings(p, mass.polygon), { mass })
  return found
}

/** расстояние от точки до ребра */
function distToEdge(doc: ProjectDoc, e: EdgeRef, p: Vec2): number {
  const room = findRoom(doc, e.roomId)
  const a = room?.vertices.find((v) => v.id === e.v1)
  const b = room?.vertices.find((v) => v.id === e.v2)
  return a && b ? closestOnSegment(p, a, b).dist : Infinity
}

/**
 * Сторона стены под точкой — материал стены со стороны одной комнаты. Решает кусок стены под курсором:
 * у наружного участка — сторона комнаты, у перегородки — сторона, к которой ближе курсор,
 * у массива — ближайшая из его граней-рёбер помещений. Угол или стык без своих граней — null:
 * он окрашивается по соседям. tolerance — точка может быть чуть мимо стены.
 */
export function wallSideAt(
  doc: ProjectDoc,
  floor: number,
  p: Vec2,
  tolerance = 0,
  segments = wallSegments(doc, floor),
  masses = wallMasses(doc, floor, segments),
): WallSideHit | null {
  const piece = pieceAt(p, segments, masses, tolerance)
  if (!piece) return null
  let edge: EdgeRef | null = null
  if ('seg' in piece) {
    const { a, b, exterior } = piece.seg
    edge = exterior || distToEdge(doc, a, p) <= distToEdge(doc, b, p) ? a : b
  } else {
    let best = Infinity
    for (const e of piece.mass.edges) {
      if (findRoom(doc, e.roomId)?.kind !== 'room') continue
      const d = distToEdge(doc, e, p)
      if (d < best) {
        best = d
        edge = e
      }
    }
  }
  if (!edge) return null
  const key = refKey(edge)
  const polygons: PolygonWithHoles[] = []
  for (const seg of segments) {
    for (const side of segmentSides(seg)) if (refKey(side.edge) === key) polygons.push([side.polygon])
  }
  for (const mass of masses) if (mass.edges.some((e) => refKey(e) === key)) polygons.push(mass.polygon)
  return { edge, polygons }
}

/** точка в стене: в участке или массиве (с допуском) */
export function inWall(p: Vec2, segments: WallSegment[], masses: WallMass[], tolerance: number): boolean {
  return (
    segments.some((s) => distToRings(p, [s.quad]) <= tolerance) ||
    masses.some((m) => distToRings(p, m.polygon) <= tolerance)
  )
}

/**
 * Материалы стен живут только на рёбрах помещений. В ранних версиях кисть ставила материал и на рёбра
 * холста (фасад): переносим его на рёбра комнат вдоль фасада, у которых своего нет, а с холста убираем.
 */
export function moveOutlineMaterialsToRooms(doc: ProjectDoc): void {
  for (const outline of doc.rooms) {
    if (outline.kind !== 'outline' || !outline.wallMaterials) continue
    for (const seg of wallSegments(doc, outline.floor)) {
      if (!seg.exterior || seg.b.roomId !== outline.id) continue
      const material = wallMaterialOf(outline, seg.b.v1, seg.b.v2)
      const room = findRoom(doc, seg.a.roomId)
      if (material && room && !wallMaterialOf(room, seg.a.v1, seg.a.v2)) {
        setWallMaterialKey(room, seg.a.v1, seg.a.v2, material)
      }
    }
    delete outline.wallMaterials
  }
}

// ─── Материал рёбер помещений с наследованием ─────────────────────────────

/**
 * Материал стены у каждого ребра помещения (ключ refKey). Свой материал ребра главнее.
 * Ребро без своего куска стены — торец уступа, где меняется толщина стены: он не сторона ни одного
 * участка и не грань массива, кистью его не выбрать. Такой торец берёт материал соседних рёбер той же
 * комнаты (только их собственный, без цепочек), при разных — более длинного.
 */
export function edgeMaterials(
  doc: ProjectDoc,
  floor: number,
  segments: WallSegment[],
  masses: WallMass[],
): Map<string, string> {
  const owned = new Set<string>()
  for (const seg of segments) for (const side of segmentSides(seg)) owned.add(refKey(side.edge))
  for (const mass of masses) for (const e of mass.edges) owned.add(refKey(e))
  const out = new Map<string, string>()
  for (const room of roomsOnFloor(doc, floor)) {
    if (room.kind !== 'room') continue
    const vs = room.vertices
    const n = vs.length
    for (let i = 0; i < n; i++) {
      const edge = edgeRefAt(room, i)
      const own = wallMaterialOf(room, edge.v1, edge.v2)
      if (own) {
        out.set(refKey(edge), own)
        continue
      }
      if (owned.has(refKey(edge))) continue
      const neighbour = (j: number): [string | undefined, number] => [
        wallMaterialOf(room, vs[j].id, vs[(j + 1) % n].id),
        dist(vs[j], vs[(j + 1) % n]),
      ]
      const inherited = majority([neighbour((i + n - 1) % n), neighbour((i + 1) % n)])
      if (inherited) out.set(refKey(edge), inherited)
    }
  }
  return out
}

/** ключ ребра помещения в результате edgeMaterials */
export const wallEdgeKey = (e: EdgeRef): string => refKey(e)

// ─── Материал в точке (3D) ────────────────────────────────────────────────

/** кусок стены с уже посчитанным материалом и рамкой — для частых запросов «какой материал здесь» */
export interface WallPiece {
  polygon: PolygonWithHoles
  box: { minX: number; minY: number; maxX: number; maxY: number }
  material: string | undefined
}

/** участки, затем массивы; материал каждого считается один раз */
export function wallPieces(doc: ProjectDoc, segments: WallSegment[], masses: WallMass[]): WallPiece[] {
  return [
    ...segments.map((s) => ({ polygon: [s.quad], box: bbox(s.quad), material: segmentMaterial(doc, s) })),
    ...masses.map((m) => ({ polygon: m.polygon, box: bbox(m.polygon[0]), material: massMaterial(doc, m, segments) })),
  ]
}

/** материал стены в точке (для граней 3D, которые не лежат на покрашенном ребре): первый кусок, в котором точка */
export function pieceMaterialAt(pieces: WallPiece[], p: Vec2, tolerance: number): string | undefined {
  for (const piece of pieces) {
    const b = piece.box
    if (p.x < b.minX - tolerance || p.x > b.maxX + tolerance || p.y < b.minY - tolerance || p.y > b.maxY + tolerance)
      continue
    if (distToRings(p, piece.polygon) <= tolerance) return piece.material
  }
  return undefined
}
