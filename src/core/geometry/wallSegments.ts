import type { EdgeRef, ProjectDoc, Vec2 } from '../model'
import { findRoom, roomsOnFloor } from '../queries'
import { edgeKey, wallMaterialOf } from '../roomMaterials'
import { edgeRefAt, MAX_WALL_THICKNESS } from './doors'
import { outwardNormal, pointInPolygon } from './polygon'
import { add, closestOnSegment, cross, dist, dot, lerp, mul, norm, sub } from './vec'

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

/** материал участка: с его стороны помещения, иначе с другой стороны */
export function segmentMaterial(doc: ProjectDoc, seg: WallSegment): string | undefined {
  const of = (e: EdgeRef) => {
    const room = findRoom(doc, e.roomId)
    return room ? wallMaterialOf(room, e.v1, e.v2) : undefined
  }
  return of(seg.a) ?? of(seg.b)
}

export interface WallGroup {
  /** рёбра по обе стороны стены */
  edges: EdgeRef[]
  segments: WallSegment[]
}

const refKey = (e: EdgeRef) => `${e.roomId}|${edgeKey(e.v1, e.v2)}`

function distToPolygon(p: Vec2, pts: Vec2[]): number {
  if (pointInPolygon(p, pts)) return 0
  let best = Infinity
  for (let i = 0; i < pts.length; i++) best = Math.min(best, closestOnSegment(p, pts[i], pts[(i + 1) % pts.length]).dist)
  return best
}

/**
 * Стена под точкой целиком: участок под курсором и всё, что связано с ним рёбрами —
 * прямая стена коридора или фасад красятся за один клик с обеих сторон.
 * tolerance — точка может быть чуть мимо полосы (угол стен, край проёма).
 */
export function wallGroupAt(doc: ProjectDoc, floor: number, p: Vec2, tolerance = 0): WallGroup | null {
  const segs = wallSegments(doc, floor)
  let hit: WallSegment | null = null
  let hitDist = tolerance
  for (const s of segs) {
    const d = distToPolygon(p, s.quad)
    if (d <= hitDist) {
      hit = s
      hitDist = d
      if (d === 0) break
    }
  }
  if (!hit) return null
  const edges = new Map<string, EdgeRef>([
    [refKey(hit.a), hit.a],
    [refKey(hit.b), hit.b],
  ])
  const group = new Set<WallSegment>([hit])
  for (let grew = true; grew; ) {
    grew = false
    for (const s of segs) {
      if (group.has(s) || !(edges.has(refKey(s.a)) || edges.has(refKey(s.b)))) continue
      group.add(s)
      edges.set(refKey(s.a), s.a)
      edges.set(refKey(s.b), s.b)
      grew = true
    }
  }
  return { edges: [...edges.values()], segments: [...group] }
}
