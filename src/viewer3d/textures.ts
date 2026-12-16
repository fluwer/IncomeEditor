// Текстуры материалов для 3D. Грузятся один раз и живут всё время работы редактора:
// disposeTree освобождает материалы, но не их текстуры.

import * as THREE from 'three'
import type { Material } from '../core/materials'
import { readToken } from '../ui/tokens'

const cache = new Map<string, Promise<THREE.Texture | null>>()
const loaded = new Map<string, THREE.Texture>()
const loader = new THREE.TextureLoader()

/** текстура материала с повтором по его размеру в мире; null — файла нет (материал остаётся цветом) */
function loadTexture(m: Material): Promise<THREE.Texture | null> {
  let p = cache.get(m.key)
  if (!p) {
    p = loader
      .loadAsync(`${import.meta.env.BASE_URL}${m.texture}`)
      .then((tex) => {
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping
        tex.colorSpace = THREE.SRGBColorSpace
        tex.repeat.set(1 / m.tileSize, 1 / m.tileSize)
        tex.anisotropy = 8
        loaded.set(m.key, tex)
        return tex
      })
      .catch(() => null)
    cache.set(m.key, p)
  }
  return p
}

/**
 * Материал three.js для поверхности: сразу — цвет материала, текстура подставляется,
 * как только загрузится (сцена перерисовывается каждый кадр).
 */
export function surfaceMaterial(m: Material, opts: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  const tex = loaded.get(m.key)
  const mat = new THREE.MeshStandardMaterial({
    color: tex ? 0xffffff : new THREE.Color(readToken(m.colorToken)),
    map: tex ?? null,
    roughness: 0.9,
    ...opts,
  })
  if (!tex) {
    void loadTexture(m).then((t) => {
      if (!t) return
      mat.map = t
      mat.color.set(0xffffff)
      mat.needsUpdate = true
    })
  }
  return mat
}
