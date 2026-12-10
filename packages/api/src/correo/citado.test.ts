import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { separarCitado } from './citado.ts'

describe('texto citado de una respuesta (T-0073)', () => {
  it('Gmail en castellano, con el encabezado partido en dos renglones', () => {
    const { propio, citado } = separarCitado(
      'Perfecto, lo mando hoy.\n\nSaludos\n\nEl lun, 9 dic 2026 a las 10:15, Ana Pérez (<\nana@bodega.test>) escribió:\n> ¿Me mandan el endoso?\n',
    )
    assert.equal(propio, 'Perfecto, lo mando hoy.\n\nSaludos')
    assert.ok(citado !== null)
    assert.ok(citado.startsWith('El lun, 9 dic 2026'))
    assert.ok(citado.endsWith('> ¿Me mandan el endoso?'))
  })

  it('Gmail en inglés y Outlook con De: / Enviado:', () => {
    assert.equal(separarCitado('Thanks!\n\nOn Mon, Dec 9, 2026 at 10:15 AM Ana <ana@bodega.test> wrote:\n> hi').propio, 'Thanks!')
    const outlook = separarCitado(
      'Adjunto la póliza.\r\n\r\n________________________________\r\nDe: Compañía <emision@compania.test>\r\nEnviado: lunes, 9 de diciembre de 2026 10:15\r\nPara: gestion@delcampobroker.com\r\nAsunto: Póliza 1234\r\n\r\nTexto anterior',
    )
    assert.equal(outlook.propio, 'Adjunto la póliza.')
    assert.ok(outlook.citado?.startsWith('De: Compañía'))
  })

  it('un bloque final con «>» y el separador «Mensaje original»', () => {
    assert.equal(separarCitado('Sí.\n> ¿Está pagada?\n>\n> Gracias').propio, 'Sí.')
    assert.equal(separarCitado('Va.\n-----Mensaje original-----\nDe: x').propio, 'Va.')
  })

  it('un reenvío o un correo sin cita quedan enteros', () => {
    const reenvio = 'Mirá esto.\n\n---------- Forwarded message ---------\nDe: Compañía <emision@compania.test>\nDate: lun, 9 dic 2026\nSubject: Rechazo\n\nEl siniestro fue rechazado.'
    assert.deepEqual(separarCitado(reenvio), { propio: reenvio, citado: null })
    assert.deepEqual(separarCitado('  Hola, ¿cómo va?  '), { propio: 'Hola, ¿cómo va?', citado: null })
    // Si todo es cita, se muestra todo: no queda un correo vacío.
    assert.deepEqual(separarCitado('> sólo cita'), { propio: '> sólo cita', citado: null })
  })
})
