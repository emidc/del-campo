import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { bloques, tramos } from './formato-comentario.ts'

describe('formato de los comentarios de la póliza', () => {
  it('arma títulos, párrafos y listas', () => {
    const texto = '## Pendientes\n- Confirmar forma de pago\n- Verificar\n  la inspección\n\nObservación final.\nSegunda línea.\n1. Uno\n2. Dos'
    assert.deepEqual(bloques(texto), [
      { tipo: 'titulo', texto: 'Pendientes' },
      { tipo: 'vinetas', items: ['Confirmar forma de pago', 'Verificar la inspección'] },
      { tipo: 'parrafo', lineas: ['Observación final.', 'Segunda línea.'] },
      { tipo: 'numerada', items: ['Uno', 'Dos'] },
    ])
  })

  it('reconoce negrita, cursiva y resaltado, también anidados', () => {
    assert.deepEqual(tramos('Vence el **05/01/2027** y ==falta la **inspección**==, _ojo_'), [
      { texto: 'Vence el ' },
      { texto: '05/01/2027', negrita: true },
      { texto: ' y ' },
      { texto: 'falta la ', resaltado: true },
      { texto: 'inspección', resaltado: true, negrita: true },
      { texto: ', ' },
      { texto: 'ojo', cursiva: true },
    ])
  })

  it('deja como texto lo que no es una marca', () => {
    assert.deepEqual(tramos('2 * 3 = 6 y mi_archivo_final.pdf'), [{ texto: '2 * 3 = 6 y mi_archivo_final.pdf' }])
    assert.deepEqual(bloques('texto sin formato'), [{ tipo: 'parrafo', lineas: ['texto sin formato'] }])
  })
})
