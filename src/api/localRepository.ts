import { del, get, set } from 'idb-keyval'
import { parseProjectFile, type ProjectFile } from '../core/schema'
import type { ProjectRepository, ProjectSummary } from './repository'

const INDEX_KEY = 'income:projects'
const projectKey = (id: string) => `income:project:${id}`

async function readIndex(): Promise<ProjectSummary[]> {
  return (await get<ProjectSummary[]>(INDEX_KEY)) ?? []
}

export const localRepository: ProjectRepository = {
  async list() {
    const index = await readIndex()
    return [...index].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  },

  async load(id) {
    const raw = await get(projectKey(id))
    return raw ? parseProjectFile(raw) : null
  },

  async save(file: ProjectFile) {
    await set(projectKey(file.doc.id), file)
    const index = (await readIndex()).filter((p) => p.id !== file.doc.id)
    index.push({ id: file.doc.id, name: file.doc.name, updatedAt: new Date().toISOString() })
    await set(INDEX_KEY, index)
  },

  async remove(id) {
    await del(projectKey(id))
    await set(
      INDEX_KEY,
      (await readIndex()).filter((p) => p.id !== id),
    )
  },
}
