// Документ проекта: чистые сериализуемые данные. Рендер 2D/3D — производная от них.
// Все координаты — в метрах, ось Y направлена вниз (как на экране и на картинке плана).

export type Id = string

export interface Vec2 {
  x: number
  y: number
}

export interface Vertex extends Vec2 {
  id: Id
}

/** outline — «холст» этажа: внешний контур квартиры вместе со стенами */
export type RoomKind = 'outline' | 'room'

export interface Room {
  id: Id
  floor: number
  kind: RoomKind
  name: string
  color: string
  /** полигон, нормализованный по часовой стрелке (на экране) */
  vertices: Vertex[]
  /** материал пола — ключ из MATERIALS (materials.ts); нет — не задан */
  floorMaterial?: string
  /**
   * Материал стены со стороны этого помещения: edgeKey(v1, v2) → ключ материала.
   * Только у помещений: у холста материалов нет, фасад красится со стороны комнат (wallSideAt).
   */
  wallMaterials?: Record<Id, string>
}

/** Подложка-план этажа. Картинка лежит в assets по assetId. */
export interface PlanImage {
  assetId: Id
  /** имя файла картинки (для карточки плана) */
  name: string
  /** показывать ли план; прозрачность отдельно и не опускается до нуля */
  visible: boolean
  widthPx: number
  heightPx: number
  /** метров на пиксель картинки */
  metersPerPixel: number
  /** дополнительная поправка по оси Y картинки (калибровка по второй стене) */
  scaleY: number
  /** центр картинки в мире */
  x: number
  y: number
  /** градусы, по часовой стрелке */
  rotation: number
  opacity: number
  calibrated: boolean
}

export interface Floor {
  index: number
  /** высота потолков, м */
  ceilingHeight: number
  plan: PlanImage | null
}

/** Ребро комнаты задаётся парой соседних вершин v1 → v2 */
export interface EdgeRef {
  roomId: Id
  v1: Id
  v2: Id
}

export type OpeningKind = 'door' | 'window'

/**
 * Проём в стене: дверь или окно. Хранится в doc.doors (имя коллекции сохранено ради совместимости).
 * По высоте проём занимает [sill, sill + height]; выше — перемычка до потолка, ниже у окна — подоконная часть.
 */
export interface Door {
  id: Id
  floor: number
  kind: OpeningKind
  /** ширина проёма, м */
  width: number
  /** высота проёма, м */
  height: number
  /** низ проёма от пола, м (у двери 0, у окна — подоконник) */
  sill: number
  /** основное ребро; t — положение центра проёма вдоль ребра (0..1) */
  a: EdgeRef & { t: number }
  /** парное ребро соседней комнаты; центр на нём — проекция центра на ребре a */
  b: EdgeRef
}

export type WaterKind = 'cold' | 'hot' | 'recirc'
export const WATER_KINDS: WaterKind[] = ['cold', 'hot', 'recirc']

export interface Item {
  id: Id
  floor: number
  roomId: Id
  /** ключ каталога */
  type: string
  name: string
  /** центр прибора */
  x: number
  y: number
  /** градусы, по часовой стрелке */
  rotation: number
  /** габарит тела прибора, м: ширина × глубина (на плане) × высота */
  width: number
  depth: number
  height: number
  /** низ прибора от пола, м */
  elevation: number
  /** высота подключения труб над полом, см */
  heightCm: number
  builtIn: boolean
  installation: boolean
  sharedRoute: boolean
  diameters: Partial<Record<WaterKind, number>>
}

/**
 * Труба от потребителя к коллектору или от коллектора к точке подключения (УВВ, ГВС, РГВС).
 * Точки трассы — промежуточные, концы берутся из позиций приборов.
 */
export interface Pipe {
  id: Id
  from: Id
  to: Id
  kind: WaterKind
  points: Vec2[]
  /** для межэтажной трубы: стояк у источника (from) или у назначения (to) */
  riserAtSource: boolean
  /** трасса построена автоматически и перестраивается при перемещении приборов */
  auto: boolean
}

export interface ProjectSettings {
  autoRoute: boolean
  riserAtSource: boolean
}

export interface ProjectDoc {
  version: 1
  id: Id
  name: string
  floors: Floor[]
  rooms: Room[]
  doors: Door[]
  items: Item[]
  pipes: Pipe[]
  settings: ProjectSettings
}

export const FLOOR_COUNT = 5
export const DEFAULT_CEILING_HEIGHT = 2.5

export function createEmptyProject(id: Id, name: string): ProjectDoc {
  return {
    version: 1,
    id,
    name,
    floors: Array.from({ length: FLOOR_COUNT }, (_, index) => ({
      index,
      ceilingHeight: DEFAULT_CEILING_HEIGHT,
      plan: null,
    })),
    rooms: [],
    doors: [],
    items: [],
    pipes: [],
    settings: { autoRoute: true, riserAtSource: false },
  }
}
