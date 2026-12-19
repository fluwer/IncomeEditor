// Материалы стен и пола в помещении. Стена хранится на рёбрах помещения: у каждого ребра —
// материал стены с этой стороны (у холста материалов нет). Ключ ребра — неупорядоченная пара id вершин:
// обход может развернуться (ensureClockwise), а пара от этого не меняется.

import { findMaterial, materialFits } from './materials'
import type { Id, Room } from './model'

export const edgeKey = (v1: Id, v2: Id): string => (v1 < v2 ? `${v1}:${v2}` : `${v2}:${v1}`)

export const wallMaterialOf = (room: Room, v1: Id, v2: Id): string | undefined => room.wallMaterials?.[edgeKey(v1, v2)]

/** null — снять материал; пустой словарь не храним */
export function setWallMaterialKey(room: Room, v1: Id, v2: Id, material: string | null): void {
  const key = edgeKey(v1, v2)
  if (material) {
    room.wallMaterials ??= {}
    room.wallMaterials[key] = material
  } else if (room.wallMaterials) {
    delete room.wallMaterials[key]
    if (!Object.keys(room.wallMaterials).length) delete room.wallMaterials
  }
}

/** убрать материалы рёбер, которых больше нет, и ключи, которых нет в каталоге */
export function pruneRoomMaterials(room: Room): void {
  if (room.floorMaterial !== undefined && !materialFits(room.floorMaterial, 'floor')) delete room.floorMaterial
  // у холста материалов нет: стена красится со стороны помещения
  if (room.kind === 'outline') delete room.wallMaterials
  if (!room.wallMaterials) return
  const n = room.vertices.length
  const edges = new Set<string>()
  for (let i = 0; i < n; i++) edges.add(edgeKey(room.vertices[i].id, room.vertices[(i + 1) % n].id))
  for (const [key, material] of Object.entries(room.wallMaterials)) {
    if (!edges.has(key) || !findMaterial(material)?.surfaces.includes('wall')) delete room.wallMaterials[key]
  }
  if (!Object.keys(room.wallMaterials).length) delete room.wallMaterials
}
