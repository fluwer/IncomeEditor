import { defineStore } from 'pinia'
import { reactive, ref, watch } from 'vue'
import type { DoorPlacement } from '../core/geometry/doors'
import type { Id, OpeningKind, PlanImage, Room, Vec2 } from '../core/model'
import type { CameraView } from '../viewer3d/scene'

export type Tool = 'select' | 'multiselect' | 'move'
export type Mode = 'idle' | 'drawPolygon' | 'drawRect' | 'editRoom'
export type Tab = 'markup' | 'water' | 'textures'

export type Selection =
  | { kind: 'room'; id: Id }
  | { kind: 'item'; id: Id }
  | { kind: 'door'; id: Id }
  | { kind: 'plan'; floor: number }
  | null

/** кисть-ластик: снимает материал со стены или пола */
export const ERASER = 'none'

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

const PALETTE_COLLAPSED_KEY = 'editor-palette-collapsed'

function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1'
  } catch {
    return false
  }
}

function writeFlag(key: string, v: boolean): void {
  try {
    localStorage.setItem(key, v ? '1' : '0')
  } catch {
    // хранилище недоступно (приватный режим) — просто не запоминаем
  }
}

const DISPLAY_KEY = 'editor-display'
const DISPLAY_FLAGS = ['roomNames', 'roomSizes', 'pipes', 'plans', 'textures', 'seeOnlyCurrentFloor', 'wallCutaway', 'snap'] as const
type DisplayFlags = Partial<Record<(typeof DISPLAY_FLAGS)[number], boolean>>

/** сохранённые флажки «Отображения»: только известные и только булевы, остальное — по умолчанию */
function readDisplay(): DisplayFlags {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(DISPLAY_KEY) ?? '{}')
    const out: DisplayFlags = {}
    if (raw && typeof raw === 'object') {
      for (const key of DISPLAY_FLAGS) {
        const v = (raw as Record<string, unknown>)[key]
        if (typeof v === 'boolean') out[key] = v
      }
    }
    return out
  } catch {
    return {}
  }
}

function writeDisplay(flags: Required<DisplayFlags>): void {
  try {
    localStorage.setItem(DISPLAY_KEY, JSON.stringify(flags))
  } catch {
    // хранилище недоступно (приватный режим) — просто не запоминаем
  }
}

/** Состояние интерфейса: не сохраняется в проект и не попадает в историю */
export const useEditorStore = defineStore('editor', () => {
  const floor = ref(1)
  const view = ref<'2d' | '3d'>('2d')
  const tab = ref<Tab>('markup')
  /** палитра раздела свёрнута (остаётся только полоса разделов); запоминается в браузере */
  const paletteCollapsed = ref(readFlag(PALETTE_COLLAPSED_KEY))
  watch(paletteCollapsed, (v) => writeFlag(PALETTE_COLLAPSED_KEY, v))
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
  /** скопированная картинка плана этажа — вставляется на другой этаж того же проекта */
  const clipboardPlan = ref<{ plan: PlanImage; floor: number; projectId: Id } | null>(null)
  /** камера 3D: сохраняется при уходе в 2D и восстанавливается, если проект и этаж те же */
  const camera3d = ref<(CameraView & { projectId: Id; floor: number }) | null>(null)
  const doorDraft = ref<DoorDraft | null>(null)
  /** кисть раздела «Текстуры»: ключ материала или ERASER; null — кисти нет */
  const brush = ref<string | null>(null)
  // кисть живёт только в своём разделе
  watch(tab, (t) => {
    if (t !== 'textures') brush.value = null
  })

  // флажки меню «Отображение» — запоминаются в браузере
  const saved = readDisplay()
  /** roomNames — названия и площади помещений (и подписи приборов), roomSizes — длины стен, textures — материалы стен и полов */
  const layers = reactive({
    roomNames: saved.roomNames ?? true,
    roomSizes: saved.roomSizes ?? true,
    pipes: saved.pipes ?? true,
    plans: saved.plans ?? true,
    textures: saved.textures ?? true,
  })
  const seeOnlyCurrentFloor = ref(saved.seeOnlyCurrentFloor ?? true)
  /** 3D: высокие только дальние наружные стены, остальные срезаны — видно трубы и приборы */
  const wallCutaway = ref(saved.wallCutaway ?? false)
  const snap = reactive({ enabled: saved.snap ?? true, step: 0.05 })
  watch(
    () => ({ ...layers, seeOnlyCurrentFloor: seeOnlyCurrentFloor.value, wallCutaway: wallCutaway.value, snap: snap.enabled }),
    writeDisplay,
  )
  /** 2D-камера: центр в метрах и масштаб в пикселях на метр */
  const camera = reactive({ x: 0, y: 0, zoom: 60 })
  /** панели лежат поверх сцены: отступы свободной области от левого и правого края сцены, px */
  const stageInsets = reactive({ left: 0, right: 0 })

  function select(sel: Selection): void {
    selection.value = sel
    multi.value = []
    if (!sel || sel.kind !== 'item' || sel.id !== pipeEditItemId.value) pipeEditItemId.value = null
  }

  function resetModes(): void {
    mode.value = 'idle'
    doorDraft.value = null
    brush.value = null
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
    // выбранный прибор переживает смену вида: выбрал в 2D — в 3D он обведён, его трубы подсвечены
    if (selection.value?.kind !== 'item') select(null)
    view.value = v
  }

  return {
    floor,
    view,
    tab,
    paletteCollapsed,
    tool,
    mode,
    selection,
    multi,
    editRoomId,
    pipeEditItemId,
    drawPoints,
    placing,
    clipboardOutline,
    clipboardPlan,
    camera3d,
    doorDraft,
    brush,
    layers,
    seeOnlyCurrentFloor,
    wallCutaway,
    snap,
    camera,
    stageInsets,
    select,
    resetModes,
    setFloor,
    setTool,
    startDrawing,
    startEditRoom,
    setView,
  }
})
