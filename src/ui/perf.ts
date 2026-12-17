// Источник метрик для счётчика производительности (PerfHud): вид, который сейчас на экране,
// регистрирует функцию-снимок. Счётчик опрашивает её сам, пару раз в секунду, —
// так метрики не дёргают реактивность Vue на каждом кадре.

/** строка счётчика: подпись, значение и пояснение во всплывающей подсказке */
export interface PerfLine {
  label: string
  value: string
  hint?: string
}

export type PerfSource = () => PerfLine[]

let source: PerfSource | null = null

export function setPerfSource(fn: PerfSource): void {
  source = fn
}

/** снять свой источник; чужой (вид уже сменился) не трогаем */
export function clearPerfSource(fn: PerfSource): void {
  if (source === fn) source = null
}

/** снимок текущего вида; нет источника — пусто */
export function readPerf(): PerfLine[] {
  try {
    return source?.() ?? []
  } catch {
    return []
  }
}
