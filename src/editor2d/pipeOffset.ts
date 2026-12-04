import { offsetPolyline, polylineOffsetAt } from '../core/geometry/polyline'
import { closestOnSegment, mul, norm, perp, sub } from '../core/geometry/vec'
import type { Vec2, WaterKind } from '../core/model'

/** Трубы разных типов рисуются со сдвигом в экранных пикселях, чтобы параллельные не сливались */
const KIND_OFFSET: Record<WaterKind, number> = { cold: -1, hot: 0, recirc: 1 }
const OFFSET_PX = 4

/** сдвиг линии в метрах при данном размере пикселя (px — метров на пиксель) */
export const pipeDrawOffset = (kind: WaterKind, px: number): number => KIND_OFFSET[kind] * OFFSET_PX * px

/** трасса так, как она нарисована: параллельно исходной, на поворотах трубы вложены друг в друга */
export const drawnPipePath = (path: Vec2[], kind: WaterKind, px: number): Vec2[] =>
  offsetPolyline(path, pipeDrawOffset(kind, px))

/** точка трассы (вершина пути index), которая после сдвига отрисовки окажется под курсором */
export function unshiftPipeVertex(path: Vec2[], index: number, kind: WaterKind, cursor: Vec2, px: number): Vec2 {
  return sub(cursor, polylineOffsetAt(path, pipeDrawOffset(kind, px), index))
}

/** куда вставить точку под курсором: отрезок нарисованной трассы (индекс в pipe.points) и точка без сдвига */
export function unshiftPipeInsert(
  path: Vec2[],
  kind: WaterKind,
  cursor: Vec2,
  px: number,
): { index: number; point: Vec2 } {
  const drawn = drawnPipePath(path, kind, px)
  let index = 0
  let best = Infinity
  for (let i = 1; i < drawn.length; i++) {
    const d = closestOnSegment(cursor, drawn[i - 1], drawn[i]).dist
    if (d < best) {
      best = d
      index = i - 1
    }
  }
  const normal = perp(norm(sub(path[index + 1], path[index])))
  return { index, point: sub(cursor, mul(normal, pipeDrawOffset(kind, px))) }
}
