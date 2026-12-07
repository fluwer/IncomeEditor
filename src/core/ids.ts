/**
 * Ключ объекта: 12 hex-символов.
 * crypto.getRandomValues, а не randomUUID: randomUUID есть только в безопасном контексте
 * (HTTPS или localhost), а редактор открывают и по http://сервер:порт.
 */
export function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6))
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}
