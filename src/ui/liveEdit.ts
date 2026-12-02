import type { ProjectDoc } from '../core/model'
import { useProjectStore } from '../stores/project'

let timer: ReturnType<typeof setTimeout> | undefined

/**
 * Правка из слайдера или поля ввода: серия быстрых изменений склеивается
 * в одну запись истории (коммит после паузы).
 */
export function liveEdit(fn: (doc: ProjectDoc) => void): void {
  const project = useProjectStore()
  project.begin()
  project.live(fn)
  clearTimeout(timer)
  timer = setTimeout(() => project.commit(), 500)
}
