import { defineStore } from 'pinia'
import { reactive, ref } from 'vue'
import type { DoorPlacement } from '../core/geometry/doors'
import type { Id, OpeningKind, Room, Vec2 } from '../core/model'

export type Tool = 'select' | 'multiselect' | 'move'
export type Mode = 'idle' | 'drawPolygon' | 'drawRect' | 'editRoom'
export type Tab = 'markup' | 'water'

export type Selection =
  | { kind: 'room'; id: Id }
  | { kind: 'item'; id: Id }
  | { kind: 'door'; id: Id }
  | { kind: 'plan'; floor: number }
  | null

/** то, что пользователь тащит из палитры */
export type Placing = { kind: 'item'; type: string } | { kind: 'door'; opening: OpeningKind } | null

/**
 * Черновик проёма: поставлен на стену, но ещё не применён (не в документе и не в истории).
 * width — ширина, которую хочет пользователь; placement.width — подогнанная под текущую стену.
 */
export interface DoorDraft {
  floor: number
  /** дверь или окно */
  opening: OpeningKind
  width: number
  placement: DoorPlacement
}

/** Состояние интерфейса: не сохраняется в проект и не попадает в историю */
export const useEditorStore = defineStore('editor', () => {
  const floor = ref(1)
  const view = ref<'2d' | '3d'>('2d')
  const tab = ref<Tab>('markup')
  const tool = ref<Tool>('select')
  const mode = ref<Mode>('idle')
  const selection = ref<Selection>(null)
  /** мультивыделение комнат */
  const multi = ref<Id[]>([])
  /** комната в режиме редактирования вершин */
  const editRoomId = ref<Id | null>(null)
  /** прибор, у которого редактируются трассы труб */
  const pipeEditItemId = ref<Id | null>(null)
  /** незамкнутый контур в режиме рисования */
  const drawPoints = ref<Vec2[]>([])
  const placing = ref<Placing>(null)
  const clipboardOutline = ref<Room | null>(null)
  const doorDraft = ref<DoorDraft | null>(null)

  /** roomNames — названия и площади помещений (и подписи приборов), roomSizes — длины стен */
  const layers = reactive({ roomNames: true, roomSizes: true, pipes: true, plans: true })
  const seeOnlyCurrentFloor = ref(true)
  /** 3D: высокие только дальние наружные стены, остальные срезаны — видно трубы и приборы */
  const wallCutaway = ref(false)
  const snap = reactive({ enabled: true, step: 0.05 })
  /** 2D-камера: центр в метрах и масштаб в пикселях на метр */
  const camera = reactive({ x: 0, y: 0, zoom: 60 })

  function select(sel: Selection): void {
    selection.value = sel
    multi.value = []
    if (!sel || sel.kind !== 'item' || sel.id !== pipeEditItemId.value) pipeEditItemId.value = null
  }

  function resetModes(): void {
    mode.value = 'idle'
    doorDraft.value = null
    editRoomId.value = null
    drawPoints.value = []
    pipeEditItemId.value = null
  }

  function setFloor(f: number): void {
    resetModes()
    select(null)
    floor.value = f
  }

  function setTool(t: Tool): void {
    resetModes()
    select(null)
    tool.value = t
  }

  function startDrawing(kind: 'drawPolygon' | 'drawRect'): void {
    if (view.value === '3d') view.value = '2d'
    resetModes()
    select(null)
    mode.value = kind
  }

  function startEditRoom(id: Id): void {
    resetModes()
    mode.value = 'editRoom'
    editRoomId.value = id
    selection.value = { kind: 'room', id }
  }

  function setView(v: '2d' | '3d'): void {
    resetModes()
    select(null)
    view.value = v
  }

  return {
    floor,
    view,
    tab,
    tool,
    mode,
    selection,
    multi,
    editRoomId,
    pipeEditItemId,
    drawPoints,
    placing,
    clipboardOutline,
    doorDraft,
    layers,
    seeOnlyCurrentFloor,
    wallCutaway,
    snap,
    camera,
    select,
    resetModes,
    setFloor,
    setTool,
    startDrawing,
    startEditRoom,
    setView,
  }
})
