/** путь к иконке прибора: public/icons/items/<ключ каталога>.png (вырезаны из Items.png старого редактора) */
export const itemIconUrl = (type: string): string => `${import.meta.env.BASE_URL}icons/items/${type}.png`
