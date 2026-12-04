import type { Door } from '../model'

/** самая маленькая высота проёма, м */
export const MIN_OPENING_HEIGHT = 0.3

export type Band = [from: number, to: number]

/**
 * Какие части стены остаются в месте проёма по высоте (от пола этажа, м):
 * below — подоконная часть окна, above — перемычка над проёмом до потолка.
 * Сам проём занимает [sill, sill + height].
 */
export function openingBands(
  door: Pick<Door, 'sill' | 'height'>,
  ceilingHeight: number,
): { below: Band | null; above: Band | null } {
  const top = Math.min(ceilingHeight, door.sill + door.height)
  return {
    below: door.sill > 1e-3 ? [0, Math.min(door.sill, ceilingHeight)] : null,
    above: ceilingHeight - top > 1e-3 ? [top, ceilingHeight] : null,
  }
}

/** причина, по которой высоты проёма недопустимы, или null */
export function openingHeightsError(sill: number, height: number, ceilingHeight: number): string | null {
  if (sill < 0) return 'Низ проёма не может быть ниже пола'
  if (height < MIN_OPENING_HEIGHT - 1e-6) return `Высота проёма не меньше ${Math.round(MIN_OPENING_HEIGHT * 100)} см`
  if (sill + height > ceilingHeight + 1e-6) return 'Проём выше потолка этажа'
  return null
}
