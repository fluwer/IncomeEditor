import type { Item, Pipe, ProjectDoc, Vec2 } from '../model'
import { findItem, itemElevation } from '../queries'
import { polylineLength } from '../geometry/vec'

/**
 * L-образная трасса между двумя точками (порт PipeManager.BuildStepPipe):
 * сначала идём вдоль большей проекции, затем поворачиваем.
 */
export function autoRoute(start: Vec2, end: Vec2): Vec2[] {
  const dx = end.x - start.x
  const dy = end.y - start.y
  if (Math.abs(dx) < 1e-6 || Math.abs(dy) < 1e-6) return []
  return Math.abs(dx) > Math.abs(dy) ? [{ x: end.x, y: start.y }] : [{ x: start.x, y: end.y }]
}

export interface PipeEnds {
  from: Item
  to: Item
}

export function pipeEnds(doc: ProjectDoc, pipe: Pipe): PipeEnds | null {
  const from = findItem(doc, pipe.from)
  const to = findItem(doc, pipe.to)
  return from && to ? { from, to } : null
}

/** горизонтальная трасса в плане: от прибора через точки к прибору */
export function pipePath(doc: ProjectDoc, pipe: Pipe): Vec2[] {
  const ends = pipeEnds(doc, pipe)
  if (!ends) return []
  return [{ x: ends.from.x, y: ends.from.y }, ...pipe.points, { x: ends.to.x, y: ends.to.y }]
}

export const isInterFloor = (ends: PipeEnds): boolean => ends.from.floor !== ends.to.floor

/** этаж, по которому идёт горизонтальная часть трубы */
export function pipeRunFloor(doc: ProjectDoc, pipe: Pipe): number | null {
  const ends = pipeEnds(doc, pipe)
  if (!ends) return null
  if (!isInterFloor(ends)) return ends.from.floor
  return pipe.riserAtSource ? ends.to.floor : ends.from.floor
}

/** точка стояка межэтажной трубы в плане */
export function riserPoint(doc: ProjectDoc, pipe: Pipe): Vec2 | null {
  const ends = pipeEnds(doc, pipe)
  if (!ends || !isInterFloor(ends)) return null
  const it = pipe.riserAtSource ? ends.from : ends.to
  return { x: it.x, y: it.y }
}

export interface PipeLength {
  horizontal: number
  vertical: number
  total: number
}

/**
 * Метраж трубы. Для труб в пределах этажа — длина трассы в плане (как в Unity-версии).
 * Для межэтажных — плюс разница абсолютных отметок подключения.
 */
export function pipeLength(doc: ProjectDoc, pipe: Pipe): PipeLength {
  const ends = pipeEnds(doc, pipe)
  if (!ends) return { horizontal: 0, vertical: 0, total: 0 }
  const horizontal = polylineLength(pipePath(doc, pipe))
  const vertical = isInterFloor(ends) ? Math.abs(itemElevation(doc, ends.to) - itemElevation(doc, ends.from)) : 0
  return { horizontal, vertical, total: horizontal + vertical }
}
