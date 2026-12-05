import type { WaterKind } from './model'

export type ItemCategory = 'consumer' | 'collector' | 'connector'

export interface CatalogEntry {
  key: string
  name: string
  /** короткая подпись для палитры и плана */
  short: string
  category: ItemCategory
  /** стандартный габарит тела прибора, м: ширина × глубина × высота (у прибора в проекте меняется) */
  width: number
  depth: number
  height: number
  /** низ прибора от пола, м: 0 — напольный, больше — подвесной */
  elevation: number
  heightCm: number
  /** какие типы воды подводятся к прибору */
  kinds: WaterKind[]
  diameters: number[]
  defaultDiameters: Partial<Record<WaterKind, number>>
  /** доступен ли «общий маршрут» */
  sharedRoute: boolean
  /** доступна ли «инсталляция» */
  installation: boolean
  /** цвет на плане — имя CSS-переменной из style.css (токены редактора) */
  colorToken: string
  /** файл модели в public/models */
  model?: string
  modelInstallation?: string
  /** для точек подключения: какой тип воды они дают коллектору */
  supplies?: WaterKind
}

/** габарит в сантиметрах: ширина, глубина, высота, низ от пола */
type Size = [number, number, number, number]
const sizeOf = ([w, d, h, e]: Size) => ({ width: w / 100, depth: d / 100, height: h / 100, elevation: e / 100 })

const ALL: WaterKind[] = ['cold', 'hot', 'recirc']
const COLD: WaterKind[] = ['cold']
const CONSUMER_COLOR = '--item-consumer'

function consumer(
  key: string,
  name: string,
  short: string,
  size: Size,
  heightCm: number,
  kinds: WaterKind[],
  diameters: number[],
  defaultDiameter: number,
  model: string,
  extra: Partial<CatalogEntry> = {},
): CatalogEntry {
  const defaultDiameters: Partial<Record<WaterKind, number>> = {}
  for (const k of kinds) defaultDiameters[k] = k === 'recirc' ? RECIRC_DIAMETER : defaultDiameter
  return {
    key,
    name,
    short,
    category: 'consumer',
    ...sizeOf(size),
    heightCm,
    kinds,
    diameters,
    defaultDiameters,
    sharedRoute: kinds.includes('hot'),
    installation: false,
    colorToken: CONSUMER_COLOR,
    model,
    ...extra,
  }
}

/** диаметр рециркуляции фиксирован */
export const RECIRC_DIAMETER = 16

export const CATALOG: CatalogEntry[] = [
  // Стандартные габариты — типовые размеры приборов, модели вписываются в них по трём осям
  // (viewer3d/models.ts). Спинка у всех приборов — верх прямоугольника на плане (к стене).
  consumer('bath', 'Ванна', 'Ванна', [170, 75, 60, 0], 30, ALL, [20], 20, 'Bathroom.obj'),
  consumer('toilet', 'Унитаз', 'Унитаз', [36, 65, 78, 0], 15, COLD, [16, 20], 16, 'Toilet.obj', {
    installation: true,
    modelInstallation: 'ToiletInstallation.obj',
  }),
  consumer('bidet', 'Биде', 'Биде', [36, 55, 45, 0], 30, ALL, [16, 20], 16, 'Bide.obj', { installation: true }),
  consumer('hygienicShower', 'Гигиенический душ', 'Гиг. душ', [11, 17, 46, 45], 90, ALL, [16, 20], 16, 'GigDush.obj', {
    installation: true,
  }),
  consumer('shower', 'Душ', 'Душ', [90, 90, 200, 0], 90, ALL, [20], 20, 'Shower.obj'),
  consumer('washBasin', 'Умывальник', 'Умывальник', [55, 45, 85, 0], 90, ALL, [16, 20], 16, 'WashBasin.obj'),
  consumer('kitchenSink', 'Кухонная раковина', 'Кух. раковина', [60, 50, 46, 65], 45, ALL, [16, 20], 16, 'KitchenSink.obj'),
  consumer('dishwasher', 'Посудомоечная машина', 'Посудомойка', [60, 55, 82, 0], 45, COLD, [16], 16, 'Dishwasher.obj'),
  consumer('washingMachine', 'Стиральная машина', 'Стиралка', [60, 60, 85, 0], 30, COLD, [16], 16, 'WashingMachine.obj'),
  consumer('wateringTap', 'Поливочный кран', 'Полив. кран', [11, 38, 45, 0], 30, COLD, [16, 20], 20, 'WateringTap.obj'),
  {
    key: 'collector',
    name: 'Коллектор',
    short: 'Коллектор',
    category: 'collector',
    ...sizeOf([30, 10, 27, 76]),
    heightCm: 90,
    kinds: ALL,
    diameters: [16, 20],
    defaultDiameters: { cold: 20, hot: 20, recirc: RECIRC_DIAMETER },
    sharedRoute: false,
    installation: false,
    colorToken: '--item-collector',
    model: 'Collector.obj',
  },
  {
    key: 'waterInlet',
    name: 'Узел ввода воды',
    short: 'УВВ',
    category: 'connector',
    ...sizeOf([40, 40, 30, 0]),
    heightCm: 30,
    kinds: [],
    diameters: [],
    defaultDiameters: {},
    sharedRoute: false,
    installation: false,
    colorToken: '--item-inlet',
    supplies: 'cold',
  },
  {
    key: 'hotConnector',
    name: 'Подключение к ГВС',
    short: 'ГВС',
    category: 'connector',
    ...sizeOf([30, 30, 10, 0]),
    heightCm: 0,
    kinds: [],
    diameters: [],
    defaultDiameters: {},
    sharedRoute: false,
    installation: false,
    colorToken: '--item-hot',
    supplies: 'hot',
  },
  {
    key: 'recircConnector',
    name: 'Подключение к РГВС',
    short: 'РГВС',
    category: 'connector',
    ...sizeOf([30, 30, 10, 0]),
    heightCm: 0,
    kinds: [],
    diameters: [],
    defaultDiameters: {},
    sharedRoute: false,
    installation: false,
    colorToken: '--item-recirc',
    supplies: 'recirc',
  },
]

/**
 * Поворот OBJ-модели в плане, градусы: угол Эйлера по Z у модели в Unity-префабе
 * (Prefabs/Items/*.prefab, у всех моделей углы (0, 180, θ)). Как он применяется — viewer3d/models.ts.
 * Унитаз и биде довёрнуты на +90° относительно Unity (там −180°): в Unity они стояли боком
 * (стрелка DIRECTION 0° против −90° у остальных), здесь спинка у всех приборов — к стене.
 */
export const MODEL_ROTATION: Record<string, number> = {
  'Bathroom.obj': 0,
  'Bide.obj': -90,
  'Collector.obj': 90,
  'Dishwasher.obj': -90,
  'GigDush.obj': -90,
  'KitchenSink.obj': -90,
  'Shower.obj': -180,
  'Toilet.obj': -90,
  'ToiletInstallation.obj': -90,
  'WashBasin.obj': 270,
  'WashingMachine.obj': 180,
  'WateringTap.obj': 180,
}

const BY_KEY = new Map(CATALOG.map((e) => [e.key, e]))

/** габарит тела прибора, м */
export interface ItemSize {
  width: number
  depth: number
  height: number
  /** низ прибора от пола */
  elevation: number
}

/** стандартный габарит типа прибора — с ним прибор ставится на план */
export function defaultSize(key: string): ItemSize {
  const { width, depth, height, elevation } = catalogEntry(key)
  return { width, depth, height, elevation }
}

export function catalogEntry(key: string): CatalogEntry {
  const entry = BY_KEY.get(key)
  if (!entry) throw new Error(`Неизвестный тип прибора: ${key}`)
  return entry
}

export const WATER_KIND_LABEL: Record<WaterKind, string> = {
  cold: 'Холодная вода',
  hot: 'Горячая вода',
  recirc: 'Рециркуляция',
}

/** цвет трубы по типу воды — имя CSS-переменной из style.css */
export const WATER_KIND_COLOR: Record<WaterKind, string> = {
  cold: '--water-cold',
  hot: '--water-hot',
  recirc: '--water-recirc',
}

/** какая точка подключения питает коллектор по данному типу воды */
export const CONNECTOR_FOR_KIND: Record<WaterKind, string> = {
  cold: 'waterInlet',
  hot: 'hotConnector',
  recirc: 'recircConnector',
}
