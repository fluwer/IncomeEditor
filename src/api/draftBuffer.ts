import type { ProjectDoc } from '../core/model'
import { parseProject } from '../core/schema'

// Аварийный буфер: запись в IndexedDB асинхронная и не успевает завершиться, если страницу
// закрывают или перезагружают сразу после правки. При уходе со страницы документ (без картинок,
// это килобайты) синхронно кладётся в localStorage и подхватывается при следующем открытии.

const key = (id: string) => `income:draft:${id}`

export function stashDraft(doc: ProjectDoc): void {
  try {
    localStorage.setItem(key(doc.id), JSON.stringify(doc))
  } catch {
    // переполнение или запрет хранилища — остаётся обычное автосохранение
  }
}

/** документ из буфера, если он есть; буфер при этом очищается */
export function takeDraft(id: string): ProjectDoc | null {
  try {
    const raw = localStorage.getItem(key(id))
    localStorage.removeItem(key(id))
    return raw ? parseProject(JSON.parse(raw)) : null
  } catch {
    return null
  }
}

export function clearDraft(id: string): void {
  try {
    localStorage.removeItem(key(id))
  } catch {
    // нечего очищать
  }
}
