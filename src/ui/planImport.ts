import { newId } from '../core/ids'
import { useProjectStore } from '../stores/project'
import { notify } from './notify'

/** по умолчанию 1 пиксель картинки = 1 см, как в Unity-версии (PPU 100, масштаб 0.01) */
const DEFAULT_METERS_PER_PIXEL = 0.01

export function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.onchange = () => resolve(input.files?.[0] ?? null)
    input.click()
  })
}

export function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

function imageSize(url: string): Promise<{ w: number; h: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight })
    img.onerror = () => reject(new Error('Не удалось прочитать картинку'))
    img.src = url
  })
}

/** Загрузить план на этаж. Старый план этажа заменяется. */
export async function importPlan(floor: number): Promise<boolean> {
  const file = await pickFile('.png,.jpg,.jpeg,image/png,image/jpeg')
  if (!file) return false
  const project = useProjectStore()
  try {
    const url = await readAsDataUrl(file)
    const { w, h } = await imageSize(url)
    const assetId = newId()
    project.assets[assetId] = url
    project.run((d) => {
      d.floors[floor].plan = {
        assetId,
        name: file.name.replace(/\.[^.]+$/, ''),
        visible: true,
        widthPx: w,
        heightPx: h,
        metersPerPixel: DEFAULT_METERS_PER_PIXEL,
        scaleY: 1,
        x: 0,
        y: 0,
        rotation: 0,
        opacity: 0.35,
        calibrated: false,
      }
    })
    notify.success('План загружен. Обведите холст — после второй точки укажите реальную длину стены.')
    return true
  } catch (e) {
    notify.error((e as Error).message)
    return false
  }
}
