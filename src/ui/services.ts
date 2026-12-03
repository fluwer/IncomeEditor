import { reactive } from 'vue'

// ─── Запрос числа (замена модалки «Ввод масштаба») ─────────────────────────

export const promptState = reactive({
  open: false,
  title: '',
  label: '',
  value: null as number | null,
  resolve: null as ((v: number | null) => void) | null,
})

export function promptNumber(title: string, label: string, initial: number | null = null): Promise<number | null> {
  promptState.resolve?.(null)
  return new Promise((resolve) => {
    Object.assign(promptState, { open: true, title, label, value: initial, resolve })
  })
}

export function closePrompt(value: number | null): void {
  const resolve = promptState.resolve
  Object.assign(promptState, { open: false, resolve: null })
  resolve?.(value)
}

// ─── Контекстное меню ──────────────────────────────────────────────────────
// Показывает ContextMenu PrimeVue в Overlays.vue: ему нужно само событие мыши (координаты).

export interface MenuOption {
  label: string
  icon?: string
  action: () => void
  danger?: boolean
}

export const menuState = reactive({
  /** растёт на каждое открытие — Overlays.vue следит за ним */
  seq: 0,
  event: null as MouseEvent | null,
  options: [] as MenuOption[],
  hide: 0,
})

export function openMenu(event: MouseEvent, options: MenuOption[]): void {
  if (!options.length) return
  menuState.event = event
  menuState.options = options
  menuState.seq++
}

export function closeMenu(): void {
  menuState.hide++
}
