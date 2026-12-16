import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { driveCon, esDeGoogle, idDeArchivo } from './drive.ts'
import { ErrorDeGoogle, PermisoRevocado, type Fetch } from './gmail.ts'
import { cuerpoDe, destinoDe } from './testing.ts'

interface Llamada {
  readonly url: string
  readonly init: RequestInit | undefined
}

const fetchDePrueba = (respuestas: Response[], llamadas: Llamada[]): Fetch =>
  (url, init) => {
    llamadas.push({ url: destinoDe(url), init })
    const respuesta = respuestas.shift()
    return respuesta === undefined ? Promise.reject(new Error('sin respuesta')) : Promise.resolve(respuesta)
  }

describe('Drive para la póliza del mail de renovación (D-0092)', () => {
  it('saca el id de un archivo o un documento de Google; una carpeta u otro sitio no', () => {
    assert.equal(idDeArchivo('https://drive.google.com/file/d/1AbC-d_9/view?usp=sharing'), '1AbC-d_9')
    assert.equal(idDeArchivo(' https://drive.google.com/file/u/1/d/xyz/view '), 'xyz')
    assert.equal(idDeArchivo('https://drive.google.com/open?id=abc123'), 'abc123')
    assert.equal(idDeArchivo('https://docs.google.com/document/d/doc_1/edit'), 'doc_1')
    assert.equal(idDeArchivo('https://drive.google.com/drive/folders/carpeta'), null)
    assert.equal(idDeArchivo('https://example.test/file/d/abc/view'), null)
    assert.equal(idDeArchivo('https://drive.google.com/open?id=a/../b'), null)
    assert.equal(idDeArchivo('no es una url'), null)
  })

  it('distingue los tipos de Google, que no tienen archivo propio', () => {
    assert.equal(esDeGoogle('application/vnd.google-apps.document'), true)
    assert.equal(esDeGoogle('application/pdf'), false)
  })

  it('lee nombre, tipo, tamaño y si se puede compartir, también en unidades compartidas', async () => {
    const llamadas: Llamada[] = []
    const drive = driveCon(
      'at',
      fetchDePrueba([Response.json({ name: 'Póliza.pdf', mimeType: 'application/pdf', size: '2048', capabilities: { canShare: true } })], llamadas),
    )
    assert.deepEqual(await drive.archivo('abc'), { nombre: 'Póliza.pdf', tipo: 'application/pdf', tamano: 2048, puedeCompartir: true })
    const url = new URL(llamadas[0]?.url ?? '')
    assert.equal(url.pathname, '/drive/v3/files/abc')
    assert.equal(url.searchParams.get('supportsAllDrives'), 'true')
    assert.equal(url.searchParams.get('fields'), 'name,mimeType,size,capabilities/canShare')
    assert.deepEqual(llamadas[0]?.init?.headers, { authorization: 'Bearer at' })
  })

  it('baja el contenido y comparte como lector sin el aviso de Drive', async () => {
    const llamadas: Llamada[] = []
    const drive = driveCon('at', fetchDePrueba([new Response('%PDF'), Response.json({ id: 'p1' })], llamadas))
    assert.equal((await drive.contenido('abc')).toString(), '%PDF')
    assert.equal(new URL(llamadas[0]?.url ?? '').searchParams.get('alt'), 'media')

    await drive.compartir('abc', 'ana@bodega.test')
    const url = new URL(llamadas[1]?.url ?? '')
    assert.equal(url.pathname, '/drive/v3/files/abc/permissions')
    assert.equal(url.searchParams.get('sendNotificationEmail'), 'false')
    assert.equal(llamadas[1]?.init?.method, 'POST')
    assert.deepEqual(JSON.parse(cuerpoDe(llamadas[1].init)), { type: 'user', role: 'reader', emailAddress: 'ana@bodega.test' })
  })

  it('comparte como lector con cualquiera que tenga el enlace', async () => {
    const llamadas: Llamada[] = []
    await driveCon('at', fetchDePrueba([Response.json({ id: 'p2' })], llamadas)).compartirConEnlace('abc')
    assert.equal(new URL(llamadas[0]?.url ?? '').pathname, '/drive/v3/files/abc/permissions')
    assert.equal(llamadas[0]?.init?.method, 'POST')
    assert.deepEqual(JSON.parse(cuerpoDe(llamadas[0].init)), { type: 'anyone', role: 'reader' })
  })

  it('un 401 es el permiso revocado y otro error se informa con su estado', async () => {
    await assert.rejects(driveCon('at', fetchDePrueba([new Response(null, { status: 401 })], [])).archivo('abc'), PermisoRevocado)
    await assert.rejects(
      driveCon('at', fetchDePrueba([new Response(null, { status: 400 })], [])).compartir('abc', 'x@afuera.test'),
      (error: unknown) => error instanceof ErrorDeGoogle && error.status === 400,
    )
  })
})
