import type { WaterKind } from './model'

export type ItemCategory = 'consumer' | 'collector' | 'connector'

export interface CatalogEntry {
  key: string
  name: string
  /** короткая подпись для палитры и плана */
  short: string
  category: ItemCategory
  /** габарит: ширина × глубина, м */
  width: number
  depth: number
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

const ALL: WaterKind[] = ['cold', 'hot', 'recirc']
const COLD: WaterKind[] = ['cold']
const CONSUMER_COLOR = '--item-consumer'

function consumer(
  key: string,
  name: string,
  short: string,
  width: number,
  depth: number,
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
    width,
    depth,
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
  consumer('bath', 'Ванна', 'Ванна', 1.8, 0.46, 30, ALL, [20], 20, 'Bathroom.obj'),
  // У унитаза и биде ширина и глубина переставлены относительно Unity (там 0.6×0.3 и 0.56×0.4):
  // Unity рисовала их боком, а здесь у всех приборов задняя сторона — верх прямоугольника (к стене)
  consumer('toilet', 'Унитаз', 'Унитаз', 0.3, 0.6, 15, COLD, [16, 20], 16, 'Toilet.obj', {
    installation: true,
    modelInstallation: 'ToiletInstallation.obj',
  }),
  consumer('bidet', 'Биде', 'Биде', 0.4, 0.56, 30, ALL, [16, 20], 16, 'Bide.obj', { installation: true }),
  consumer('hygienicShower', 'Гигиенический душ', 'Гиг. душ', 0.4, 0.4, 90, ALL, [16, 20], 16, 'GigDush.obj', {
    installation: true,
  }),
  consumer('shower', 'Душ', 'Душ', 0.7, 0.7, 90, ALL, [20], 20, 'Shower.obj'),
  consumer('washBasin', 'Умывальник', 'Умывальник', 0.655, 0.49, 90, ALL, [16, 20], 16, 'WashBasin.obj'),
  consumer('kitchenSink', 'Кухонная раковина', 'Кух. раковина', 0.56, 0.5, 45, ALL, [16, 20], 16, 'KitchenSink.obj'),
  consumer('dishwasher', 'Посудомоечная машина', 'Посудомойка', 0.545, 0.598, 45, COLD, [16], 16, 'Dishwasher.obj'),
  consumer('washingMachine', 'Стиральная машина', 'Стиралка', 0.6, 0.6, 30, COLD, [16], 16, 'WashingMachine.obj'),
  consumer('wateringTap', 'Поливочный кран', 'Полив. кран', 0.2, 0.2, 30, COLD, [16, 20], 20, 'WateringTap.obj'),
  {
    key: 'collector',
    name: 'Коллектор',
    short: 'Коллектор',
    category: 'collector',
    width: 0.3,
    depth: 0.1,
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
    width: 0.4,
    depth: 0.4,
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
    width: 0.3,
    depth: 0.3,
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
    width: 0.3,
    depth: 0.3,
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
