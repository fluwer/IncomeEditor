import type { Vec2 } from '../model'

export function snapValue(value: number, step: number): number {
  return step > 0 ? Math.round(value / step) * step : value
}

export function snapToGrid(p: Vec2, step: number): Vec2 {
  return { x: snapValue(p.x, step), y: snapValue(p.y, step) }
}

export interface AlignResult {
  point: Vec2
  /** координаты направляющих, если сработало выравнивание */
  guideX: number | null
  guideY: number | null
}

/** Выравнивание по осям: если X или Y близки к координате другой точки — прилипаем к ней */
export function alignToPoints(p: Vec2, others: Vec2[], threshold: number): AlignResult {
  let guideX: number | null = null
  let guideY: number | null = null
  let bestDx = threshold
  let bestDy = threshold
  for (const o of others) {
    const dx = Math.abs(o.x - p.x)
    const dy = Math.abs(o.y - p.y)
    if (dx <= bestDx) {
      bestDx = dx
      guideX = o.x
    }
    if (dy <= bestDy) {
      bestDy = dy
      guideY = o.y
    }
  }
  return { point: { x: guideX ?? p.x, y: guideY ?? p.y }, guideX, guideY }
}
