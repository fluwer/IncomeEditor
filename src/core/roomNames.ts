// Названия помещений, из которых выбирают чипами. Сам список — настройка редактора
// (stores/settings.ts), здесь — значения по умолчанию и проверка.

export const DEFAULT_ROOM_NAMES: readonly string[] = [
  'Кухня',
  'Гостиная',
  'Спальня',
  'Детская',
  'Кабинет',
  'Прихожая',
  'Коридор',
  'Холл',
  'Санузел',
  'Ванная',
  'Гардеробная',
  'Котельная',
]

/** только строки, без пробелов по краям, без пустых и без повторов (регистр не важен); порядок сохраняется */
export function normalizeRoomNames(list: unknown): string[] {
  if (!Array.isArray(list)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const v of list) {
    if (typeof v !== 'string') continue
    const name = v.trim()
    const key = name.toLowerCase()
    if (!name || seen.has(key)) continue
    seen.add(key)
    out.push(name)
  }
  return out
}

/** имя без номера повтора: «Спальня 2» → «Спальня» */
export function roomNameBase(name: string): string {
  return /^(.*\S) \d+$/.exec(name)?.[1] ?? name
}
