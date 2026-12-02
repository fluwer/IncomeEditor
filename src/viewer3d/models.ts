import * as THREE from 'three'
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js'

const loader = new OBJLoader()
const cache = new Map<string, Promise<THREE.Group | null>>()

/** Загрузка OBJ-модели прибора; MTL у моделей тривиальные (белый), материал задаём сами */
export function loadModel(file: string): Promise<THREE.Group | null> {
  let p = cache.get(file)
  if (!p) {
    p = loader
      .loadAsync(`${import.meta.env.BASE_URL}models/${file}`)
      .then((group) => {
        const mat = new THREE.MeshStandardMaterial({ color: 0xf1f1f1, roughness: 0.35, metalness: 0.05 })
        group.traverse((o) => {
          if (o instanceof THREE.Mesh) {
            o.material = mat
            o.castShadow = true
            // геометрия и материал общие для всех копий — не освобождаем при пересборке сцены
            o.userData.shared = true
          }
        })
        return normalize(group)
      })
      .catch(() => null)
    cache.set(file, p)
  }
  return p
}

/**
 * Приводим модель к единичной ширине по X, ставим на пол (minY = 0) и центрируем в плане.
 * Дальше модель масштабируется под ширину прибора из каталога (как в Unity: по sizeInRealMeters.x).
 */
function normalize(group: THREE.Group): THREE.Group {
  const box = new THREE.Box3().setFromObject(group)
  const size = box.getSize(new THREE.Vector3())
  const center = box.getCenter(new THREE.Vector3())
  const wrapper = new THREE.Group()
  group.position.set(-center.x, -box.min.y, -center.z)
  wrapper.add(group)
  const k = size.x > 1e-6 ? 1 / size.x : 1
  wrapper.scale.setScalar(k)
  const outer = new THREE.Group()
  outer.add(wrapper)
  return outer
}
