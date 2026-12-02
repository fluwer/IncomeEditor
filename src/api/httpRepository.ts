import { parseProjectFile, type ProjectFile } from '../core/schema'
import type { ProjectRepository, ProjectSummary } from './repository'

/**
 * Заготовка под FastAPI-бэкенд. Эндпоинты — предположение, поправить под реальный контракт.
 *   GET    /projects            → ProjectSummary[]
 *   GET    /projects/{id}       → ProjectFile
 *   PUT    /projects/{id}       ← ProjectFile
 *   DELETE /projects/{id}
 * Авторизация — Bearer-токен аккаунта.
 */
export function createHttpRepository(baseUrl: string, getToken: () => string | null): ProjectRepository {
  async function request(path: string, init: RequestInit = {}): Promise<Response> {
    const token = getToken()
    const res = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...init.headers,
      },
    })
    if (!res.ok && res.status !== 404) throw new Error(`Ошибка сервера: ${res.status}`)
    return res
  }

  return {
    async list() {
      return (await (await request('/projects')).json()) as ProjectSummary[]
    },
    async load(id) {
      const res = await request(`/projects/${encodeURIComponent(id)}`)
      return res.status === 404 ? null : parseProjectFile(await res.json())
    },
    async save(file: ProjectFile) {
      await request(`/projects/${encodeURIComponent(file.doc.id)}`, { method: 'PUT', body: JSON.stringify(file) })
    },
    async remove(id) {
      await request(`/projects/${encodeURIComponent(id)}`, { method: 'DELETE' })
    },
  }
}
