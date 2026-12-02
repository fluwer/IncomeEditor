import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import { UserError } from '../core/commands'
import { createEmptyProject, type ProjectDoc } from '../core/model'
import { notify } from '../ui/notify'

const HISTORY_LIMIT = 200

/**
 * Документ проекта + история. Любая мутация идёт через run() (одно действие)
 * или через begin() / live() / commit() (перетаскивание: много мутаций — одна запись в истории).
 */
export const useProjectStore = defineStore('project', () => {
  const doc = ref<ProjectDoc>(createEmptyProject('local', 'Новый проект'))
  /** картинки планов: assetId → dataURL. Не входят в историю. */
  const assets = ref<Record<string, string>>({})

  const past = shallowRef<string[]>([])
  const future = shallowRef<string[]>([])
  let pending: string | null = null

  const canUndo = computed(() => past.value.length > 0)
  const canRedo = computed(() => future.value.length > 0)

  const snapshot = () => JSON.stringify(doc.value)
  const restore = (json: string) => {
    doc.value = JSON.parse(json)
  }

  function push(before: string) {
    past.value = [...past.value.slice(-HISTORY_LIMIT + 1), before]
    future.value = []
  }

  function handle(e: unknown): void {
    if (e instanceof UserError) notify.warning(e.message)
    else throw e
  }

  /** Одно действие = одна запись в истории. При отказе документ откатывается. */
  function run<T>(fn: (doc: ProjectDoc) => T): T | undefined {
    const before = snapshot()
    try {
      const result = fn(doc.value)
      if (snapshot() !== before) push(before)
      return result
    } catch (e) {
      restore(before)
      handle(e)
      return undefined
    }
  }

  function begin(): void {
    pending ??= snapshot()
  }

  /** мутация внутри транзакции; отказ не откатывает транзакцию, просто игнорируется */
  function live(fn: (doc: ProjectDoc) => void): boolean {
    try {
      fn(doc.value)
      return true
    } catch (e) {
      if (e instanceof UserError) return false
      throw e
    }
  }

  function commit(finalize?: (doc: ProjectDoc) => void): void {
    if (pending === null) return
    try {
      finalize?.(doc.value)
    } catch (e) {
      handle(e)
    }
    if (snapshot() !== pending) push(pending)
    pending = null
  }

  function cancel(): void {
    if (pending !== null) restore(pending)
    pending = null
  }

  function undo(): void {
    const prev = past.value[past.value.length - 1]
    if (prev === undefined) return
    future.value = [...future.value, snapshot()]
    past.value = past.value.slice(0, -1)
    restore(prev)
  }

  function redo(): void {
    const next = future.value[future.value.length - 1]
    if (next === undefined) return
    past.value = [...past.value, snapshot()]
    future.value = future.value.slice(0, -1)
    restore(next)
  }

  function load(newDoc: ProjectDoc, newAssets: Record<string, string>): void {
    doc.value = newDoc
    assets.value = newAssets
    past.value = []
    future.value = []
    pending = null
  }

  /** картинки, на которые ссылается документ (лишние не сохраняем) */
  function usedAssets(): Record<string, string> {
    const out: Record<string, string> = {}
    for (const f of doc.value.floors) {
      if (f.plan && assets.value[f.plan.assetId]) out[f.plan.assetId] = assets.value[f.plan.assetId]
    }
    return out
  }

  return { doc, assets, canUndo, canRedo, run, begin, live, commit, cancel, undo, redo, load, usedAssets }
})
