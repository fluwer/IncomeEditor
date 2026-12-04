// Черновик проёма (двери или окна): поставлен на стену из палитры, двигается и меняет ширину,
// в документ попадает только по «Применить». Общий для контроллера холста и панели свойств.

import * as cmd from '../core/commands'
import {
  doorGeometry,
  findDoorPlacement,
  OPENING_DEFAULTS,
  resizeDoorFromEnd,
  type DoorPlacement,
} from '../core/geometry/doors'
import type { OpeningKind, Vec2 } from '../core/model'
import { useEditorStore } from '../stores/editor'
import { useProjectStore } from '../stores/project'
import { notify } from '../ui/notify'

/** радиус прилипания проёма к стене, px */
export const DOOR_SNAP_PX = 24

/** превью при перетаскивании из палитры: стандартная ширина типа, подогнанная под стену */
export function previewDoor(p: Vec2, snapDistance: number, opening: OpeningKind): DoorPlacement | null {
  const editor = useEditorStore()
  const project = useProjectStore()
  const d = OPENING_DEFAULTS[opening]
  return findDoorPlacement(project.doc, editor.floor, p, d.width, snapDistance, {
    autoFit: true,
    minWidth: d.minWidth,
  })
}

export function startDoorDraft(placement: DoorPlacement, opening: OpeningKind): void {
  const editor = useEditorStore()
  editor.resetModes()
  editor.select(null)
  editor.doorDraft = { floor: editor.floor, opening, width: OPENING_DEFAULTS[opening].width, placement }
}

/** тело черновика тянут за курсор: проём скользит по стене и может перейти на другую */
export function moveDoorDraft(p: Vec2, snapDistance: number): void {
  const editor = useEditorStore()
  const project = useProjectStore()
  const draft = editor.doorDraft
  if (!draft) return
  const next = findDoorPlacement(project.doc, draft.floor, p, draft.width, snapDistance, {
    autoFit: true,
    minWidth: OPENING_DEFAULTS[draft.opening].minWidth,
  })
  if (next) draft.placement = next
}

/** торцевая ручка: противоположный край остаётся на месте */
export function resizeDoorDraft(end: -1 | 1, p: Vec2): void {
  const editor = useEditorStore()
  const project = useProjectStore()
  const draft = editor.doorDraft
  const pl = draft?.placement
  if (!draft || !pl?.valid || !pl.b) return
  const minWidth = OPENING_DEFAULTS[draft.opening].minWidth
  const r = resizeDoorFromEnd(project.doc, { a: pl.a, b: pl.b, width: pl.width }, end, p, minWidth)
  if (!r) return
  const g = doorGeometry(project.doc, { a: { ...pl.a, t: r.t }, b: pl.b, width: r.width }, 0)
  if (!g) return
  draft.width = r.width
  draft.placement = { ...pl, a: { ...pl.a, t: r.t }, width: r.width, quad: g.quad, center: g.centerA }
}

/** ширина числом: проём остаётся на том же месте стены, без подгонки — если не влезает, причина видна */
export function setDoorDraftWidth(width: number): void {
  const editor = useEditorStore()
  const project = useProjectStore()
  const draft = editor.doorDraft
  if (!draft) return
  draft.width = width
  const next = findDoorPlacement(project.doc, draft.floor, draft.placement.center, width, 0.05, {
    minWidth: OPENING_DEFAULTS[draft.opening].minWidth,
  })
  if (next) draft.placement = next
}

export function applyDoorDraft(): void {
  const editor = useEditorStore()
  const project = useProjectStore()
  const draft = editor.doorDraft
  if (!draft) return
  if (!draft.placement.valid) {
    notify.warning(draft.placement.reason ?? 'Здесь нельзя поставить проём')
    return
  }
  const door = project.run((d) => cmd.addDoor(d, draft.floor, draft.placement, draft.opening))
  if (!door) return
  editor.doorDraft = null
  editor.select({ kind: 'door', id: door.id })
}

export function cancelDoorDraft(): void {
  useEditorStore().doorDraft = null
}
