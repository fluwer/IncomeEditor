import type { Vec2, WaterKind } from '../core/model'

/** Трубы разных типов рисуются со сдвигом в экранных пикселях, чтобы параллельные не сливались */
const KIND_OFFSET: Record<WaterKind, number> = { cold: -1, hot: 0, recirc: 1 }
const OFFSET_PX = 4

/** сдвиг линии в метрах при данном размере пикселя (px — метров на пиксель) */
export const pipeDrawOffset = (kind: WaterKind, px: number): number => KIND_OFFSET[kind] * OFFSET_PX * px

/** точка трассы, которая после сдвига отрисовки окажется под курсором */
export function unshiftPipePoint(kind: WaterKind, cursor: Vec2, px: number): Vec2 {
  const o = pipeDrawOffset(kind, px)
  return { x: cursor.x - o, y: cursor.y - o }
}
