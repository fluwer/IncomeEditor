import type { Vec2 } from '../model'
import type { Clearance } from './doors'
import { rayHit } from './polygon'
import { add, mul, perp, rotate } from './vec'

/** отрезки короче этого не показываем: прибор вплотную к стене */
const MIN_CLEARANCE = 0.005

/**
 * Расстояния от прибора до стен помещения: из середины каждой стороны прибора наружу,
 * по её нормали, до первой стены. Оси прибора — как на плане: перед +Y, спинка −Y,
 * поворот по часовой стрелке (ось Y вниз).
 */
export function itemClearances(room: Vec2[], center: Vec2, rotationDeg: number, w: number, d: number): Clearance[] {
  const sides: { dir: Vec2; half: number }[] = [
    { dir: { x: 0, y: 1 }, half: d / 2 },
    { dir: { x: 0, y: -1 }, half: d / 2 },
    { dir: { x: 1, y: 0 }, half: w / 2 },
    { dir: { x: -1, y: 0 }, half: w / 2 },
  ]
  const out: Clearance[] = []
  for (const s of sides) {
    const dir = rotate(s.dir, rotationDeg)
    const from = add(center, mul(dir, s.half))
    const t = rayHit(from, dir, room)
    if (t === null || t < MIN_CLEARANCE) continue
    // подпись — сбоку от линии, а не на ней
    out.push({ from, to: add(from, mul(dir, t)), length: t, side: perp(dir) })
  }
  return out
}
