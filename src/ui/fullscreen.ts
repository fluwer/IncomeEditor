import { ref } from 'vue'

/**
 * Полноэкранный режим редактора.
 * В полном экране браузер забирает Esc себе и по первому нажатию выходит из него — до страницы
 * отмена не доходит. Keyboard Lock API (браузеры на Chromium) отдаёт Esc странице: короткое
 * нажатие отменяет действие в редакторе, а для выхода браузер просит удерживать Esc.
 * Где API нет (Firefox, Safari), всё работает по-старому.
 */

interface KeyboardLock {
  lock?(keys: string[]): Promise<void>
  unlock?(): void
}

const keyboard = (): KeyboardLock | undefined => (navigator as Navigator & { keyboard?: KeyboardLock }).keyboard

export const isFullscreen = ref(!!document.fullscreenElement)

document.addEventListener('fullscreenchange', () => {
  isFullscreen.value = !!document.fullscreenElement
  // вышли любым способом (удержание Esc, F11, кнопка) — блокировка больше не нужна
  if (!document.fullscreenElement) keyboard()?.unlock?.()
})

export async function toggleFullscreen(): Promise<void> {
  if (document.fullscreenElement) {
    keyboard()?.unlock?.()
    await document.exitFullscreen()
    return
  }
  await document.documentElement.requestFullscreen({ navigationUI: 'hide' })
  try {
    await keyboard()?.lock?.(['Escape'])
  } catch {
    // браузер не дал перехватить Esc — остаётся обычное поведение
  }
}
