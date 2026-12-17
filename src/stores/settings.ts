import { defineStore } from 'pinia'
import { ref, watch } from 'vue'
import { DEFAULT_ROOM_NAMES, normalizeRoomNames } from '../core/roomNames'

const ROOM_NAMES_KEY = 'editor-room-names'
const SHOW_PERF_KEY = 'editor-show-perf'

/** сохранённый список помещений; пустой или испорченный — стандартный */
function readRoomNames(): string[] {
  try {
    const raw = localStorage.getItem(ROOM_NAMES_KEY)
    const names = raw ? normalizeRoomNames(JSON.parse(raw)) : []
    return names.length ? names : [...DEFAULT_ROOM_NAMES]
  } catch {
    return [...DEFAULT_ROOM_NAMES]
  }
}

function writeRoomNames(names: string[]): void {
  try {
    localStorage.setItem(ROOM_NAMES_KEY, JSON.stringify(names))
  } catch {
    // хранилище недоступно (приватный режим) — просто не запоминаем
  }
}

function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1'
  } catch {
    return false
  }
}

function writeFlag(key: string, v: boolean): void {
  try {
    localStorage.setItem(key, v ? '1' : '0')
  } catch {
    // хранилище недоступно (приватный режим) — просто не запоминаем
  }
}

/** Настройки редактора: общие для всех проектов, запоминаются в браузере */
export const useSettingsStore = defineStore('settings', () => {
  /** названия помещений, из которых выбирают чипами */
  const roomNames = ref(readRoomNames())
  watch(roomNames, writeRoomNames)
  /** счётчик FPS и нагрузки поверх сцены */
  const showPerf = ref(readFlag(SHOW_PERF_KEY))
  watch(showPerf, (v) => writeFlag(SHOW_PERF_KEY, v))
  /** открыт диалог настроек */
  const open = ref(false)

  return { roomNames, showPerf, open }
})
