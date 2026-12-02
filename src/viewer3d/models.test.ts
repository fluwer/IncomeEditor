import { readFileSync } from 'node:fs'
import * as THREE from 'three'
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js'
import { describe, expect, it } from 'vitest'
import { MODEL_ROTATION } from '../core/catalog'
import { rotate } from '../core/geometry/vec'
import { normalize } from './models'

function load(file: string): THREE.Group {
  const text = readFileSync(new URL(`../../public/models/${file}`, import.meta.url), 'utf8')
  return normalize(new OBJLoader().parse(text), MODEL_ROTATION[file])
}

/**
 * Где в плане самая высокая часть модели (бачок унитаза, смеситель), относительно центра.
 * Модель ставится так же, как в сцене: держатель повёрнут на −rotation вокруг вертикали.
 * Возвращаем координаты плана (x вправо, y вниз): в сцене это (x, z).
 */
function topPartOffset(file: string, rotationDeg: number): { x: number; y: number } {
  const holder = new THREE.Group()
  holder.rotation.y = (-rotationDeg * Math.PI) / 180
  holder.add(load(file))
  holder.updateMatrixWorld(true)
  const pts: THREE.Vector3[] = []
  holder.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return
    const pos = o.geometry.getAttribute('position')
    for (let i = 0; i < pos.count; i++) pts.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld))
  })
  const maxY = Math.max(...pts.map((p) => p.y))
  const top = pts.filter((p) => p.y > maxY * 0.9)
  const c = top.reduce((s, p) => s.add(p), new THREE.Vector3()).multiplyScalar(1 / top.length)
  return { x: c.x, y: c.z }
}

describe('3D-модели приборов', () => {
  it('стоят на полу и отцентрованы в плане', () => {
    for (const file of Object.keys(MODEL_ROTATION)) {
      const box = new THREE.Box3().setFromObject(load(file))
      expect(box.min.y, file).toBeCloseTo(0, 5)
      expect((box.min.x + box.max.x) / 2, file).toBeCloseTo(0, 5)
      expect((box.min.z + box.max.z) / 2, file).toBeCloseTo(0, 5)
    }
  })

  // у этих моделей самая высокая часть однозначно у стены: бачок, спинка, смеситель
  it('задняя сторона модели совпадает с задней стороной в 2D при любом повороте', () => {
    for (const file of ['Toilet.obj', 'ToiletInstallation.obj', 'Bide.obj', 'KitchenSink.obj']) {
      for (const deg of [0, 90, 180, 270, 45]) {
        // в 2D задняя сторона — локальная −y, повёрнутая на тот же угол
        const back = rotate({ x: 0, y: -1 }, deg)
        const top = topPartOffset(file, deg)
        const len = Math.hypot(top.x, top.y)
        const cos = (top.x * back.x + top.y * back.y) / len
        expect(cos, `${file} @ ${deg}°`).toBeGreaterThan(0.9)
      }
    }
  })
})
