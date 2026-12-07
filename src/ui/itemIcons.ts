/**
 * Абсолютный адрес файла из public/. С относительным base сборки ('./') путь вида
 * './icons/…' внутри CSS-переменной (mask: var(--icon)) браузер разрешает от файла стилей
 * в assets/, а не от страницы, — поэтому собираем полный URL от адреса документа.
 */
export const publicUrl = (path: string): string => new URL(`${import.meta.env.BASE_URL}${path}`, document.baseURI).href

/** путь к иконке прибора: public/icons/items/<ключ каталога>.png (вырезаны из Items.png старого редактора) */
export const itemIconUrl = (type: string): string => publicUrl(`icons/items/${type}.png`)
