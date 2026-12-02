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

export interface MenuOption {
  label: string
  action: () => void
  danger?: boolean
}

export const menuState = reactive({
  show: false,
  x: 0,
  y: 0,
  options: [] as MenuOption[],
})

export function openMenu(x: number, y: number, options: MenuOption[]): void {
  if (!options.length) return
  Object.assign(menuState, { show: true, x, y, options })
}

export function closeMenu(): void {
  menuState.show = false
}
