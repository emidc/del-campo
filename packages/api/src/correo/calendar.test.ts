import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { minutosDeAviso, plazoSugerido, esperaPronunciamiento } from '../agenda/agendar.ts'
import { calendarCon, cuerpoDeEvento, type EventoDeCalendar } from './calendar.ts'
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

const EVENTO: EventoDeCalendar = {
  titulo: 'Pedir certificado',
  descripcion: 'Cliente: Bodega Ejemplo',
  fecha: '2026-12-31',
  hora: null,
  avisoMinutos: 900,
  enlace: 'https://broker.example.test/tareas/t1',
  clave: 'tarea:t1',
}

describe('agendar en Google Calendar', () => {
  it('una tarea sin hora va todo el día, sin ocupar la agenda, con el link de vuelta y la clave privada', () => {
    const cuerpo = cuerpoDeEvento(EVENTO)
    assert.deepEqual(cuerpo.start, { date: '2026-12-31' })
    assert.deepEqual(cuerpo.end, { date: '2027-01-01' })
    assert.equal(cuerpo.transparency, 'transparent')
    assert.deepEqual(cuerpo.reminders, { useDefault: false, overrides: [{ method: 'popup', minutes: 900 }] })
    assert.deepEqual(cuerpo.source, { title: 'Broker OS', url: 'https://broker.example.test/tareas/t1' })
    assert.deepEqual(cuerpo.extendedProperties, { private: { brokerOs: 'tarea:t1' } })
    assert.match(String(cuerpo.description), /En Broker OS: https:\/\/broker\.example\.test\/tareas\/t1$/)
  })

  it('con hora dura media hora en hora de Mendoza, aunque cruce la medianoche', () => {
    const cuerpo = cuerpoDeEvento({ ...EVENTO, hora: '23:45', avisoMinutos: null })
    assert.deepEqual(cuerpo.start, { dateTime: '2026-12-31T23:45:00', timeZone: 'America/Argentina/Mendoza' })
    assert.deepEqual(cuerpo.end, { dateTime: '2027-01-01T00:15:00', timeZone: 'America/Argentina/Mendoza' })
    assert.equal(cuerpo.transparency, 'opaque')
    assert.deepEqual(cuerpo.reminders, { useDefault: false, overrides: [] })
  })

  it('el aviso: con hora, tantos días antes; todo el día, a las 9 de ese día', () => {
    assert.equal(minutosDeAviso(1, true), 1440)
    assert.equal(minutosDeAviso(1, false), 900)
    assert.equal(minutosDeAviso(7, false), 7 * 1440 - 540)
    assert.equal(minutosDeAviso(null, false), null)
  })

  it('el plazo de la compañía se sugiere 30 días después de salir de Documentación, o de hoy', () => {
    assert.equal(plazoSugerido('2026-12-10T14:00:00.000Z', '2026-12-13'), '2027-01-09')
    assert.equal(plazoSugerido(null, '2026-12-13'), '2027-01-12')
  })

  it('se ofrece agendar el plazo sólo después de Documentación y antes del pago', () => {
    assert.equal(esperaPronunciamiento('DENUNCIA'), false)
    assert.equal(esperaPronunciamiento('DOCUMENTACION'), false)
    assert.equal(esperaPronunciamiento('INSPECCION'), true)
    assert.equal(esperaPronunciamiento('LIQUIDACION'), true)
    assert.equal(esperaPronunciamiento('PAGO'), false)
    assert.equal(esperaPronunciamiento('CIERRE'), false)
    assert.equal(esperaPronunciamiento(null), false)
  })

  it('busca el evento por la clave privada, en el calendario principal, sin los borrados', async () => {
    const llamadas: Llamada[] = []
    const calendar = calendarCon('at', fetchDePrueba([Response.json({ items: [{ id: 'ev1', htmlLink: 'https://calendar.google.com/ev1' }] })], llamadas))
    assert.deepEqual(await calendar.buscar('tarea:t1'), { id: 'ev1', enlace: 'https://calendar.google.com/ev1', fecha: null, hora: null })
    const url = new URL(llamadas[0]?.url ?? '')
    assert.equal(url.pathname, '/calendar/v3/calendars/primary/events')
    assert.equal(url.searchParams.get('privateExtendedProperty'), 'brokerOs=tarea:t1')
    assert.equal(url.searchParams.get('showDeleted'), 'false')
    assert.deepEqual(llamadas[0]?.init?.headers, { authorization: 'Bearer at' })
  })

  it('crea o actualiza el evento y devuelve su link', async () => {
    const llamadas: Llamada[] = []
    const calendar = calendarCon(
      'at',
      fetchDePrueba([Response.json({ items: [] }), Response.json({ htmlLink: 'https://calendar.google.com/e1' }), Response.json({ htmlLink: 'https://calendar.google.com/e2' })], llamadas),
    )
    assert.equal(await calendar.buscar('tarea:t1'), null)
    assert.equal(await calendar.crear(EVENTO), 'https://calendar.google.com/e1')
    assert.equal(llamadas[1]?.init?.method, 'POST')
    assert.equal((JSON.parse(cuerpoDe(llamadas[1].init)) as { summary: string }).summary, 'Pedir certificado')
    assert.equal(await calendar.actualizar('ev 1', EVENTO), 'https://calendar.google.com/e2')
    assert.equal(llamadas[2]?.init?.method, 'PUT', 'reemplaza el evento entero: pasar de todo el día a con hora no choca con lo anterior')
    assert.equal(new URL(llamadas[2].url).pathname, '/calendar/v3/calendars/primary/events/ev%201')
  })

  it('informa cuándo es el evento, en hora de Mendoza, y lo corre de día sin tocar la hora ni lo que dura', async () => {
    const llamadas: Llamada[] = []
    const start = { dateTime: '2026-12-28T13:30:00Z', timeZone: 'America/Argentina/Mendoza' }
    const end = { dateTime: '2026-12-28T15:00:00Z', timeZone: 'America/Argentina/Mendoza' }
    const calendar = calendarCon(
      'at',
      fetchDePrueba([Response.json({ items: [{ id: 'ev1', start }] }), Response.json({ start, end }), Response.json({ id: 'ev1' }), Response.json({ items: [{ id: 'ev2', start: { date: '2026-12-31' } }] })], llamadas),
    )
    const evento = await calendar.buscar('tarea:t1')
    assert.deepEqual([evento?.fecha, evento?.hora], ['2026-12-28', '10:30'])
    await calendar.mover('ev1', '2027-01-04')
    assert.equal(llamadas[2]?.init?.method, 'PATCH')
    assert.deepEqual(JSON.parse(cuerpoDe(llamadas[2].init)), {
      start: { ...start, dateTime: '2027-01-04T13:30:00Z' },
      end: { ...end, dateTime: '2027-01-04T15:00:00Z' },
    })
    const todoElDia = await calendar.buscar('tarea:t2')
    assert.deepEqual([todoElDia?.fecha, todoElDia?.hora], ['2026-12-31', null])
  })

  it('borra el evento; si ya no estaba, no falla', async () => {
    const llamadas: Llamada[] = []
    const calendar = calendarCon('at', fetchDePrueba([new Response(null, { status: 204 }), new Response(null, { status: 410 })], llamadas))
    await calendar.borrar('ev 1')
    assert.equal(llamadas[0]?.init?.method, 'DELETE')
    assert.equal(new URL(llamadas[0].url).pathname, '/calendar/v3/calendars/primary/events/ev%201')
    await calendar.borrar('ev1')
    await assert.rejects(calendarCon('at', fetchDePrueba([new Response(null, { status: 500 })], [])).borrar('ev1'), ErrorDeGoogle)
  })

  it('un 401 es permiso revocado; otro error, de Google', async () => {
    await assert.rejects(calendarCon('at', fetchDePrueba([new Response(null, { status: 401 })], [])).buscar('x'), PermisoRevocado)
    await assert.rejects(calendarCon('at', fetchDePrueba([new Response(null, { status: 403 })], [])).crear(EVENTO), ErrorDeGoogle)
  })

  it('un evento de varios días termina el día siguiente al último; con horas, a la hora de fin', () => {
    const vacaciones = cuerpoDeEvento({ ...EVENTO, fecha: '2026-12-28', hasta: { fecha: '2027-01-08', hora: null } })
    assert.deepEqual(vacaciones.start, { date: '2026-12-28' })
    assert.deepEqual(vacaciones.end, { date: '2027-01-09' })
    const reunion = cuerpoDeEvento({ ...EVENTO, fecha: '2026-12-21', hora: '10:00', hasta: { fecha: '2026-12-21', hora: '11:30' } })
    assert.deepEqual(reunion.end, { dateTime: '2026-12-21T11:30:00', timeZone: 'America/Argentina/Mendoza' })
    assert.equal(reunion.recurrence, undefined)
    const inspeccion = cuerpoDeEvento({ ...EVENTO, fecha: '2026-12-15', hora: '09:00', hasta: { fecha: '2026-12-17', hora: '13:00' } })
    assert.deepEqual(inspeccion.start, { dateTime: '2026-12-15T09:00:00', timeZone: 'America/Argentina/Mendoza' })
    assert.deepEqual(inspeccion.end, { dateTime: '2026-12-15T13:00:00', timeZone: 'America/Argentina/Mendoza' })
    assert.deepEqual(inspeccion.recurrence, ['RRULE:FREQ=DAILY;UNTIL=20261218T025959Z'], 'de 9 a 13 cada día, hasta el 17 a las 23:59 de Mendoza')
  })
})
