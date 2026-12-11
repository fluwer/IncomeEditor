// Горячие клавиши редактора: одни и те же подписи на кнопках и в подсказках.
// Обработчик — editor2d/controller.ts (onKeyDown). W A S D и стрелки заняты сдвигом холста.

export const HOTKEYS = {
  apply: 'Enter',
  cancel: 'Esc',
  delete: 'Del',
  undo: 'Ctrl+Z',
  redo: 'Ctrl+Shift+Z',
  toolSelect: 'V',
  toolMultiselect: 'G',
  toolMove: 'M',
  fitFloor: 'F',
  floors: '0–4',
  drawPolygon: 'P',
  drawRect: 'B',
  rotateCw: 'R',
  rotateCcw: 'Shift+R',
  edit: 'E',
  toggleView: 'Tab',
} as const

export type HotkeyAction = keyof typeof HOTKEYS

/** «Выбор · V» — подсказка для кнопки-иконки */
export const withKey = (label: string, action: HotkeyAction): string => `${label} · ${HOTKEYS[action]}`
