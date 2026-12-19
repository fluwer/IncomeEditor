import { z } from 'zod'
import { CATALOG } from './catalog'
import type { ProjectDoc } from './model'
import { moveOutlineMaterialsToRooms } from './geometry/wallSegments'
import { pruneRoomMaterials } from './roomMaterials'

const vec2 = z.object({ x: z.number(), y: z.number() })
const kind = z.enum(['cold', 'hot', 'recirc'])
const edgeRef = z.object({ roomId: z.string(), v1: z.string(), v2: z.string() })

export const projectSchema = z.object({
  version: z.literal(1),
  id: z.string(),
  name: z.string(),
  floors: z.array(
    z.object({
      index: z.number().int(),
      ceilingHeight: z.number().positive(),
      plan: z
        .object({
          assetId: z.string(),
          // поля появились позже — у старых проектов подставляются значения по умолчанию
          name: z.string().default('План'),
          visible: z.boolean().default(true),
          widthPx: z.number(),
          heightPx: z.number(),
          metersPerPixel: z.number().positive(),
          scaleY: z.number().positive(),
          x: z.number(),
          y: z.number(),
          rotation: z.number(),
          opacity: z.number(),
          calibrated: z.boolean(),
        })
        .nullable(),
    }),
  ),
  rooms: z.array(
    z.object({
      id: z.string(),
      floor: z.number().int(),
      kind: z.enum(['outline', 'room']),
      name: z.string(),
      color: z.string(),
      vertices: z.array(vec2.extend({ id: z.string() })),
      // материалы появились позже — у старых проектов их нет, и это значит «не задан»
      floorMaterial: z.string().optional(),
      wallMaterials: z.record(z.string(), z.string()).optional(),
    }),
  ),
  doors: z.array(
    z.object({
      id: z.string(),
      floor: z.number().int(),
      // тип и высоты проёма появились позже — старые проекты читаются как двери 2.1 м
      kind: z.enum(['door', 'window']).default('door'),
      width: z.number().positive(),
      height: z.number().positive().default(2.1),
      sill: z.number().min(0).default(0),
      a: edgeRef.extend({ t: z.number() }),
      b: edgeRef,
    }),
  ),
  items: z.array(
    z.object({
      id: z.string(),
      floor: z.number().int(),
      roomId: z.string(),
      type: z.string(),
      name: z.string(),
      x: z.number(),
      y: z.number(),
      rotation: z.number(),
      // габарит появился позже — у старых проектов его нет, дописываем стандартный (parseProject)
      width: z.number().optional(),
      depth: z.number().optional(),
      height: z.number().optional(),
      elevation: z.number().optional(),
      heightCm: z.number(),
      builtIn: z.boolean(),
      installation: z.boolean(),
      sharedRoute: z.boolean(),
      diameters: z.partialRecord(kind, z.number()),
    }),
  ),
  pipes: z.array(
    z.object({
      id: z.string(),
      from: z.string(),
      to: z.string(),
      kind,
      points: z.array(vec2),
      riserAtSource: z.boolean(),
      auto: z.boolean(),
    }),
  ),
  settings: z.object({ autoRoute: z.boolean(), riserAtSource: z.boolean() }),
})

/** Файл проекта: документ + картинки планов (dataURL), чтобы проект был самодостаточным */
export const projectFileSchema = z.object({
  format: z.literal('income-editor-project'),
  doc: projectSchema,
  assets: z.record(z.string(), z.string()),
})

export interface ProjectFile {
  format: 'income-editor-project'
  doc: ProjectDoc
  assets: Record<string, string>
}

/** Разбор документа с миграциями старых сохранений */
export function parseProject(data: unknown): ProjectDoc {
  const doc = projectSchema.parse(data)
  // приборы без габарита (до трёхмерных размеров) получают стандартный габарит своего типа
  for (const item of doc.items) {
    const std = CATALOG.find((e) => e.key === item.type)
    item.width ??= std?.width ?? 0.3
    item.depth ??= std?.depth ?? 0.3
    item.height ??= std?.height ?? 0.3
    item.elevation ??= std?.elevation ?? 0
  }
  // материалы, которых больше нет в каталоге, и материалы пропавших рёбер не тянем дальше
  moveOutlineMaterialsToRooms(doc as ProjectDoc)
  for (const room of doc.rooms) pruneRoomMaterials(room)
  return doc as ProjectDoc
}

export function parseProjectFile(data: unknown): ProjectFile {
  const file = projectFileSchema.parse(data)
  return { ...file, doc: parseProject(file.doc) } as ProjectFile
}
