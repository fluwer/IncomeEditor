import { z } from 'zod'
import type { ProjectDoc } from './model'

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

/** Миграции по полю version появятся здесь, когда формат начнёт меняться */
export function parseProject(data: unknown): ProjectDoc {
  return projectSchema.parse(data) as ProjectDoc
}

export function parseProjectFile(data: unknown): ProjectFile {
  return projectFileSchema.parse(data) as ProjectFile
}
