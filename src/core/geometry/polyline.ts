import type { Vec2 } from '../model'
import { add, dot, len, mul, norm, perp, sub } from './vec'

/** предел удлинения сдвига на остром углу (в долях d), чтобы не было «шипов» */
const MITER_LIMIT = 3

/** направление ближайшего ненулевого отрезка от вершины i назад (step = −1) или вперёд (step = 1) */
function segmentDir(points: Vec2[], i: number, step: -1 | 1): Vec2 | null {
  for (let j = i + step; j >= 0 && j < points.length; j += step) {
    const v = step < 0 ? sub(points[i], points[j]) : sub(points[j], points[i])
    if (len(v) > 1e-6) return norm(v)
  }
  return null
}

/**
 * Сдвиг вершины i при параллельном переносе ломаной на d влево по ходу:
 * на изломе — по биссектрисе, так что на обоих отрезках расстояние ровно d.
 */
export function polylineOffsetAt(points: Vec2[], d: number, i: number): Vec2 {
  const dirIn = segmentDir(points, i, -1)
  const dirOut = segmentDir(points, i, 1)
  const a = dirIn ?? dirOut
  const b = dirOut ?? dirIn
  if (!a || !b) return { x: 0, y: 0 }
  const n1 = perp(a)
  const n2 = perp(b)
  const k = 1 + dot(n1, n2)
  // разворот на 180°: биссектрисы нет — сдвигаем по нормали входящего отрезка
  if (k < 1e-6) return mul(n1, d)
  let m = mul(add(n1, n2), 1 / k)
  const l = len(m)
  if (l > MITER_LIMIT) m = mul(m, MITER_LIMIT / l)
  return mul(m, d)
}

/**
 * Параллельная ломаная на расстоянии d влево по ходу (d < 0 — вправо).
 * Число точек то же, что у исходной: индексы вершин совпадают.
 */
export function offsetPolyline(points: Vec2[], d: number): Vec2[] {
  if (Math.abs(d) < 1e-12) return points.map((p) => ({ x: p.x, y: p.y }))
  return points.map((p, i) => add(p, polylineOffsetAt(points, d, i)))
}
