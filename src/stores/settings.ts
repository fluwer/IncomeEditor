import { defineStore } from 'pinia'
import { ref, watch } from 'vue'
import { DEFAULT_ROOM_NAMES, normalizeRoomNames } from '../core/roomNames'

const ROOM_NAMES_KEY = 'editor-room-names'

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

/** Настройки редактора: общие для всех проектов, запоминаются в браузере */
export const useSettingsStore = defineStore('settings', () => {
  /** названия помещений, из которых выбирают чипами */
  const roomNames = ref(readRoomNames())
  watch(roomNames, writeRoomNames)
  /** открыт диалог настроек */
  const open = ref(false)

  return { roomNames, open }
})
