/**
 * Значение CSS-токена из style.css. Нужно там, где var() недоступен: материалы three.js.
 * Ссылки вида var(--status-info) браузер к этому моменту уже подставил.
 */
export function readToken(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
}

/** var(--token) для атрибутов SVG и инлайновых стилей */
export const tokenVar = (name: string): string => `var(${name})`
