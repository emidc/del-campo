import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { cleanPortalAccess, cleanPortalUrl } from './portal-access.ts'

describe('dirección del portal', () => {
  it('suma https:// si falta y deja la que vino con esquema', () => {
    assert.equal(cleanPortalUrl(' productores.sintetica.com.ar '), 'https://productores.sintetica.com.ar/')
    assert.equal(cleanPortalUrl('HTTP://sintetica.com.ar/login?origen=pas'), 'http://sintetica.com.ar/login?origen=pas')
  })

  it('rechaza lo que no es una dirección web pública: otro esquema, sin dominio o con usuario adentro', () => {
    for (const valor of ['javascript:alert(1)', 'ftp://sintetica.com.ar', 'localhost', 'no es una dirección', 'https://pas:clave@sintetica.com.ar'])
      assert.equal(cleanPortalUrl(valor), null, valor)
  })
})

describe('datos de un acceso', () => {
  it('deja al productor con su nombre canónico y vacíos el código y el portal que no vinieron', () => {
    assert.deepEqual(cleanPortalAccess({ producer: '  jose ', username: ' jdc ', producerCode: '  ', portalUrl: '' }), {
      kind: 'ok',
      data: { producer: 'Josefina del Campo', username: 'jdc', producerCode: null, portalUrl: null },
    })
    assert.deepEqual(cleanPortalAccess({ producer: 'Alejandro  Sintético', username: 'ale', producerCode: ' 77 ', portalUrl: '' }), {
      kind: 'ok',
      data: { producer: 'Alejandro Sintético', username: 'ale', producerCode: '77', portalUrl: null },
    })
  })

  it('dice qué falta', () => {
    const base = { producer: 'Manuel', username: 'mdc', producerCode: '', portalUrl: '' }
    assert.deepEqual(cleanPortalAccess({ ...base, producer: ' ' }), { kind: 'invalid', problem: 'productor' })
    assert.deepEqual(cleanPortalAccess({ ...base, username: '' }), { kind: 'invalid', problem: 'usuario' })
    assert.deepEqual(cleanPortalAccess({ ...base, producerCode: '9'.repeat(61) }), { kind: 'invalid', problem: 'codigo' })
    assert.deepEqual(cleanPortalAccess({ ...base, portalUrl: 'mailto:pas@sintetica.com.ar' }), { kind: 'invalid', problem: 'portal' })
  })
})
