import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { limpiarVariable, partesDe, problemaDePlantilla, textoDePlantilla, variablesDe } from './plantillas.ts'

describe('plantillas de WhatsApp', () => {
  it('parte el texto aprobado en lo fijo y sus variables', () => {
    assert.equal(variablesDe('poliza_renovada'), 8)
    assert.equal(variablesDe('recordatorio_de_pago'), 8)
    assert.equal(variablesDe('recordatorio_de_pago_link'), 9)
    assert.equal(variablesDe('seguimiento'), 3)
    assert.deepEqual(partesDe('seguimiento').slice(0, 4), ['Hola ', 1, ' 👋 Soy ', 2])
  })

  it('arma el texto que le llega al cliente', () => {
    assert.equal(
      textoDePlantilla('seguimiento', ['Ana', 'Victoria', 'la renovación de tu póliza de auto']),
      'Hola Ana 👋 Soy Victoria, de Del Campo Broker.\n\nTe escribo para continuar con la gestión que solicitaste sobre la renovación de tu póliza de auto. ' +
        'Para poder seguir por acá, respondé este mensaje cuando puedas.\n\n¡Gracias! 🙌',
    )
  })

  it('no deja enviar variables vacías, con saltos de línea o de más', () => {
    assert.equal(problemaDePlantilla('seguimiento', ['Ana', 'Victoria', 'la renovación']), null)
    assert.notEqual(problemaDePlantilla('seguimiento', ['Ana', 'Victoria']), null)
    assert.notEqual(problemaDePlantilla('seguimiento', ['Ana', '', 'la renovación']), null)
    assert.notEqual(problemaDePlantilla('seguimiento', ['Ana', 'Victoria', 'la\nrenovación']), null)
    assert.notEqual(problemaDePlantilla('seguimiento', ['Ana', 'Victoria', 'x'.repeat(201)]), null)
    assert.equal(limpiarVariable('  la\nrenovación\t de  tu póliza '), 'la renovación de tu póliza')
  })
})
