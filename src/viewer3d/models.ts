import * as THREE from 'three'
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js'
import { readToken } from '../ui/tokens'

const loader = new OBJLoader()
const cache = new Map<string, Promise<THREE.Group | null>>()

/**
 * Загрузка OBJ-модели прибора; MTL у моделей тривиальные (белый), материал задаём сами.
 * rotationDeg — поворот модели в плане из Unity-префаба (см. catalog.ts, modelRotation).
 */
export function loadModel(file: string, rotationDeg: number): Promise<THREE.Group | null> {
  const key = `${file}@${rotationDeg}`
  let p = cache.get(key)
  if (!p) {
    p = loader
      .loadAsync(`${import.meta.env.BASE_URL}models/${file}`)
      .then((group) => {
        const mat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(readToken('--scene-fixture')),
          roughness: 0.35,
          metalness: 0.05,
        })
        group.traverse((o) => {
          if (o instanceof THREE.Mesh) {
            o.material = mat
            o.castShadow = true
            // геометрия и материал общие для всех копий — не освобождаем при пересборке сцены
            o.userData.shared = true
          }
        })
        return normalize(group, rotationDeg)
      })
      .catch(() => null)
    cache.set(key, p)
  }
  return p
}

/**
 * Перевод координат OBJ в сцену. Модели выгружены из SketchUp с вертикальной осью Z.
 * В Unity-префабах модель стоит с углами Эйлера (0, 180, θ), импорт OBJ в Unity зеркалит X,
 * а план там лежит в плоскости XY с высотой по −Z. Если свести всё это к нашему плану
 * (x вправо, y вниз, высота вверх), получаем:
 *   план x = x·cosθ + y·sinθ,   план y = x·sinθ − y·cosθ,   высота = z
 * В three.js сцена — (план x, высота, план y). Определитель матрицы равен 1, так что зеркала нет.
 */
function objToScene(rotationDeg: number): THREE.Matrix4 {
  const t = (rotationDeg * Math.PI) / 180
  const c = Math.round(Math.cos(t) * 1e9) / 1e9
  const s = Math.round(Math.sin(t) * 1e9) / 1e9
  // prettier-ignore
  return new THREE.Matrix4().set(
    c, s, 0, 0,
    0, 0, 1, 0,
    s, -c, 0, 0,
    0, 0, 0, 1,
  )
}

/**
 * Разворачиваем модель как в Unity, ставим на пол (minY = 0) и центрируем в плане.
 * Размер модели (ширина по X сцены, глубина по Z, высота по Y) кладём в userData.footprint —
 * по нему модель вписывается в габарит прибора (fitScale).
 */
export function normalize(group: THREE.Group, rotationDeg: number): THREE.Group {
  const oriented = new THREE.Group()
  oriented.applyMatrix4(objToScene(rotationDeg))
  oriented.add(group)
  const box = new THREE.Box3().setFromObject(oriented)
  const size = box.getSize(new THREE.Vector3())
  const center = box.getCenter(new THREE.Vector3())
  oriented.position.set(-center.x, -box.min.y, -center.z)
  const outer = new THREE.Group()
  outer.add(oriented)
  outer.userData.footprint = { width: size.x, depth: size.z, height: size.y }
  return outer
}

/**
 * Масштаб по трём осям, при котором модель точно совпадает с габаритом прибора: Ш × В × Г.
 * Модели из SketchUp сделаны приблизительно (стиралка 55 см в высоту, ванна 57 см в глубину),
 * а размеры на плане и в 3D должны быть одни и те же — поэтому вписываем по каждой оси отдельно.
 */
export function fitScale(model: THREE.Object3D, width: number, depth: number, height: number): THREE.Vector3 {
  const fp = model.userData.footprint as { width: number; depth: number; height: number } | undefined
  const k = (want: number, have: number | undefined) => (have && have > 1e-6 ? want / have : 1)
  return new THREE.Vector3(k(width, fp?.width), k(height, fp?.height), k(depth, fp?.depth))
}
