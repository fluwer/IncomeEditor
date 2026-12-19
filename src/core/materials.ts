// Каталог материалов стен и полов. В документе хранится только ключ материала.
// Теплопроводность — задел для расчёта теплопотерь: толщина стены берётся из геометрии плана.

export type Surface = 'wall' | 'floor'

/** штриховка стены на плане (по мотивам ГОСТ 2.306) */
export type Hatch = 'brick' | 'concrete' | 'aerated' | 'timber' | 'plain'

export interface Material {
  key: string
  name: string
  surfaces: Surface[]
  /** теплопроводность λ, Вт/(м*К), справочно (СП 50.13330, условия эксплуатации Б) — уточняется при расчёте */
  conductivity: number
  /** файл текстуры в public/textures */
  texture: string
  /** сколько метров в мире занимает одна картинка текстуры (по данным Poly Haven) */
  tileSize: number
  hatch: Hatch
  /** цвет — имя CSS-переменной из style.css (токены редактора) */
  colorToken: string
}

export const MATERIALS: Material[] = [
  {
    key: 'brick',
    name: 'Кирпич',
    surfaces: ['wall'],
    conductivity: 0.81,
    texture: 'textures/brick.jpg',
    tileSize: 1,
    hatch: 'brick',
    colorToken: '--mat-brick',
  },
  {
    key: 'concrete',
    name: 'Бетон',
    surfaces: ['wall'],
    conductivity: 2.04,
    texture: 'textures/concrete.jpg',
    tileSize: 2.71,
    hatch: 'concrete',
    colorToken: '--mat-concrete',
  },
  {
    key: 'aerated',
    name: 'Газобетон',
    surfaces: ['wall'],
    conductivity: 0.15,
    texture: 'textures/aerated.jpg',
    tileSize: 2,
    hatch: 'aerated',
    colorToken: '--mat-aerated',
  },
  {
    key: 'timber',
    name: 'Дерево',
    surfaces: ['wall'],
    conductivity: 0.18,
    texture: 'textures/timber.jpg',
    tileSize: 1.87,
    hatch: 'timber',
    colorToken: '--mat-timber',
  },
  {
    key: 'screed',
    name: 'Бетон (стяжка)',
    surfaces: ['floor'],
    conductivity: 0.93,
    texture: 'textures/concrete.jpg',
    tileSize: 2.71,
    hatch: 'concrete',
    colorToken: '--mat-screed',
  },
  {
    key: 'parquet',
    name: 'Дерево',
    surfaces: ['floor'],
    conductivity: 0.18,
    texture: 'textures/parquet.jpg',
    tileSize: 3.4,
    hatch: 'plain',
    colorToken: '--mat-parquet',
  },
  {
    key: 'tile',
    name: 'Плитка',
    surfaces: ['floor'],
    conductivity: 1.05,
    texture: 'textures/tiles.jpg',
    tileSize: 1.9,
    hatch: 'plain',
    colorToken: '--mat-tile',
  },
]

export const findMaterial = (key: string | undefined): Material | undefined =>
  key === undefined ? undefined : MATERIALS.find((m) => m.key === key)

export const materialsFor = (surface: Surface): Material[] => MATERIALS.filter((m) => m.surfaces.includes(surface))

/** материал подходит для поверхности (неизвестный ключ — нет) */
export const materialFits = (key: string, surface: Surface): boolean => !!findMaterial(key)?.surfaces.includes(surface)
