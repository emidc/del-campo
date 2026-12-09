import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { describe, it } from 'node:test'

import { cifrar, claveDeTokens, descifrar } from './cifrado.ts'

describe('cifrado del permiso de Google (T-0073)', () => {
  const clave = randomBytes(32)

  it('descifra lo que cifró, y cada cifrado es distinto', () => {
    const a = cifrar('1//permiso-de-prueba', clave)
    const b = cifrar('1//permiso-de-prueba', clave)
    assert.notDeepEqual(a, b)
    assert.equal(descifrar(a, clave), '1//permiso-de-prueba')
  })

  it('no descifra con otra clave ni con datos alterados', () => {
    const datos = cifrar('1//permiso-de-prueba', clave)
    assert.throws(() => descifrar(datos, randomBytes(32)))
    const alterado = Buffer.from(datos)
    alterado[alterado.length - 1] = (alterado[alterado.length - 1] ?? 0) ^ 1
    assert.throws(() => descifrar(alterado, clave))
  })

  it('exige una clave de 32 bytes', () => {
    assert.equal(claveDeTokens(clave.toString('base64')).length, 32)
    assert.throws(() => claveDeTokens(randomBytes(16).toString('base64')), /32 bytes/)
  })
})
