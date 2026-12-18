// La póliza renovada y el recordatorio de pago por mail y por WhatsApp contra Postgres real, con datos sintéticos,
// un Gmail y un Meta de mentira. Cada caso corre en una transacción revertida. Requiere DATABASE_URL.

import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, describe, it } from 'node:test'

import postgres from 'postgres'

import type { SendOutcome, TemplateMessage } from '../comunicacion/integration/cloud-api.ts'
import type { EnvioConfigurado } from '../comunicacion/seccion.ts'
import { cifrar } from '../correo/cifrado.ts'
import { PERMISO_DE_DRIVE, PERMISO_DE_GMAIL } from '../correo/config.ts'
import { ErrorDeGoogle, PermisoRevocado } from '../correo/gmail.ts'
import { DriveDePrueba, GmailDePrueba } from '../correo/testing.ts'
import type { Principal } from '../session/admission.ts'
import { enviosDePolizasCon, type DependenciasDeEnvio } from './mail.ts'
import { enviarMailDePagoCon, prepararMailDePagoCon } from './pago.ts'
import { enviarMailDeRenovacionCon, prepararMailDeRenovacionCon } from './renovacion.ts'
import {
  enviarWhatsappDePagoCon,
  enviarWhatsappDeRenovacionCon,
  prepararWhatsappDePagoCon,
  prepararWhatsappDeRenovacionCon,
} from './whatsapp.ts'

const databaseUrl = process.env.DATABASE_URL
if (databaseUrl === undefined || databaseUrl === '') {
  throw new Error('DATABASE_URL no está configurada: el envío de pólizas requiere PostgreSQL real.')
}

const sql = postgres(databaseUrl, { max: 1, prepare: false, onnotice: () => undefined })

after(async () => {
  await sql.end()
})

class Rollback extends Error {}

const descartable = async (accion: (tx: postgres.TransactionSql) => Promise<void>): Promise<void> => {
  try {
    await sql.begin(async (tx) => {
      await accion(tx)
      throw new Rollback()
    })
  } catch (error) {
    if (!(error instanceof Rollback)) throw error
  }
}

const CLAVE = randomBytes(32)
const ETIQUETA = 'Label_7'
const VGV = 'vgv@delcamposeguros.com'
const MJC = 'mjc@delcamposeguros.com'
const principal = (email: string): Principal => ({ sub: `sub-${email}`, email, displayName: null })

const id = (filas: readonly { id: string }[]): string => {
  const [fila] = filas
  if (fila === undefined) throw new Error('sin fila')
  return fila.id
}

const integrante = async (tx: postgres.TransactionSql, email: string, nombre: string | null): Promise<string> => {
  const usuario = id(await tx<{ id: string }[]>`
    insert into app_user (email, status, auth_provider, role, display_name)
    values (${email}, 'ACTIVE', 'google', 'OPERADOR', ${nombre}) returning id`)
  await tx`insert into user_credential (user_id, provider, subject) values (${usuario}, 'google', ${`sub-${email}`})`
  return usuario
}

interface Mundo {
  readonly bodega: string
  readonly ana: string
  readonly renovada: string
  readonly sinCompletar: string
  /** La póliza personal de Ana, que es contacto de Bodega. */
  readonly deAna: string
}

/**
 * Bodega es cliente, con un mail propio, uno mal importado y un contacto, Ana, con otro.
 * Su póliza renovada está completa y con el enlace de Drive; otra no. Ana tiene además
 * una póliza personal. Victoria tiene su Gmail conectado con el permiso para enviar;
 * Martín no tiene Gmail.
 */
const sembrar = async (tx: postgres.TransactionSql): Promise<Mundo> => {
  const bodega = id(await tx<{ id: string }[]>`insert into party (kind) values ('ORGANIZATION') returning id`)
  await tx`insert into organization_profile (party_id, legal_name) values (${bodega}, 'BODEGA SINTÉTICA SA')`
  await tx`
    insert into contact_point (party_id, channel, value, normalized_value, is_primary)
    values (${bodega}, 'EMAIL', 'Admin@Bodega.test', 'admin@bodega.test', true),
           (${bodega}, 'EMAIL', 'pagos@bodega.test; otro@bodega.test', 'pagos@bodega.test; otro@bodega.test', false)`
  const ana = id(await tx<{ id: string }[]>`insert into party (kind) values ('PERSON') returning id`)
  await tx`insert into person_profile (party_id, first_name, last_name) values (${ana}, 'Ana', 'Sintética')`
  // Teléfonos: el principal va primero; uno sin característica no se ofrece.
  await tx`
    insert into contact_point (party_id, channel, value, normalized_value, is_primary)
    values (${bodega}, 'PHONE', '0261 425-0101', '2614250101', true),
           (${bodega}, 'WHATSAPP', '+54 9 261 555-0101', '5492615550101', false),
           (${bodega}, 'PHONE', '425-0101', '4250101', false)`
  await tx`insert into contact_point (party_id, channel, value, normalized_value) values (${ana}, 'EMAIL', 'ana@bodega.test', 'ana@bodega.test')`
  await tx`insert into contact_point (party_id, channel, value, normalized_value) values (${ana}, 'PHONE', '2615550202', '2615550202')`
  await tx`insert into organization_membership (organization_party_id, person_party_id) values (${bodega}, ${ana})`

  const org = id(await tx<{ id: string }[]>`insert into party (kind) values ('ORGANIZATION') returning id`)
  await tx`insert into organization_profile (party_id, legal_name) values (${org}, 'Aseguradora Sintética SA')`
  const aseguradora = id(await tx<{ id: string }[]>`
    insert into insurer (organization_party_id, canonical_name) values (${org}, 'Aseguradora Sintética') returning id`)
  const poliza = async (numero: string, completa: boolean, drive: string | null, tomador = bodega): Promise<string> => {
    const p = id(await tx<{ id: string }[]>`
      insert into policy (insurer_id, policy_number, complete, drive_url)
      values (${aseguradora}, ${numero}, ${completa}, ${drive}) returning id`)
    await tx`
      insert into policy_version (
        policy_id, version_number, effective_from, holder_party_id, product_reference, term_start_date, term_end_date,
        renewal_mode, premium, currency, status, payment_method, source_event_type, source_event_id
      ) values (
        ${p}, 1, '2026-12-01', ${tomador}, 'Integral de comercio', '2026-12-01', '2027-12-01',
        'MANUAL', 1000, 'ARS', 'ACTIVE', 'Débito automático', 'Polizas', ${`zoho-${numero}`}
      )`
    return p
  }
  const renovada = await poliza('SIN-2027', true, 'https://drive.google.com/file/d/sintetico/view')
  const sinCompletar = await poliza('SIN-2028', false, null)
  const deAna = await poliza('SIN-2029', true, 'https://drive.google.com/file/d/ana/view', ana)

  const vgv = await integrante(tx, VGV, 'Victoria González')
  await integrante(tx, MJC, null)
  await tx`
    insert into communication.mailbox (user_id, email_address, refresh_token, label_id, history_id, status, last_sync_at, scopes)
    values (${vgv}, ${VGV}, ${cifrar(`rt-${VGV}`, CLAVE)}, ${ETIQUETA}, '1000', 'ACTIVE', now(), ${[PERMISO_DE_GMAIL]}::text[])`
  return { bodega, ana, renovada, sinCompletar, deAna }
}

const dependencias = (tx: postgres.TransactionSql, gmail: GmailDePrueba, drive?: DriveDePrueba): DependenciasDeEnvio => ({
  sql: tx,
  clave: CLAVE,
  tokenDeAcceso: () => Promise.resolve('at'),
  gmail: () => gmail,
  ...(drive === undefined ? {} : { drive: () => drive }),
})

const envios = async (tx: postgres.TransactionSql) => [
  ...(await tx<{ policy_id: string; reason: string; channel: string; recipient: string; email_thread_id: string | null }[]>`
    select policy_id, reason, channel, recipient, email_thread_id from communication.policy_delivery`),
]

describe('La póliza renovada por mail', () => {
  it('precarga el texto, sin el premio, para los mails propios del tomador', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const mail = await prepararMailDeRenovacionCon(dependencias(tx, new GmailDePrueba(VGV)), principal(VGV), m.renovada)
      assert.equal(mail.estado, 'LISTO')
      assert.deepEqual(mail.destinatarios, ['admin@bodega.test'], 'los de la empresa, no los de sus contactos ni uno mal cargado')
      assert.equal(mail.descartados, 1)
      assert.deepEqual(mail.de.map((d) => d.direccion), [VGV])
      assert.equal(mail.asunto, 'Tu póliza renovada: Aseguradora Sintética n.º SIN-2027')
      assert.match(mail.cuerpo, /^Hola, Bodega Sintética SA:/)
      assert.match(mail.cuerpo, /https:\/\/drive\.google\.com\/file\/d\/sintetico\/view/)
      assert.match(mail.cuerpo, /Saludos,\nVictoria González\nDel Campo Broker$/)
      assert.doesNotMatch(mail.cuerpo, /1000|premio/i)
      assert.deepEqual(mail.envios, [])

      assert.deepEqual(await prepararMailDeRenovacionCon(dependencias(tx, new GmailDePrueba(VGV)), principal(VGV), m.sinCompletar), { estado: 'INCOMPLETA' })
      assert.deepEqual(await prepararMailDeRenovacionCon(dependencias(tx, new GmailDePrueba(VGV)), principal(MJC), m.renovada), { estado: 'SIN_CONECTAR' })
      assert.deepEqual(await prepararMailDeRenovacionCon(dependencias(tx, new GmailDePrueba(VGV)), principal(VGV), 'no-es-un-id'), { estado: 'INEXISTENTE' })
    })
  })

  it('envía desde el Gmail de quien toca el botón, registra el envío y guarda el mail en la ficha con la etiqueta', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const gmail = new GmailDePrueba(VGV)
      const resultado = await enviarMailDeRenovacionCon(dependencias(tx, gmail), principal(VGV), {
        polizaId: m.renovada,
        para: 'ADMIN@bodega.test ',
        asunto: 'Tu póliza renovada',
        cuerpo: 'Hola, ¿cómo estás?\r\nAcá va la póliza.',
      })
      assert.equal(resultado.estado, 'ENVIADO')
      assert.deepEqual(gmail.enviados, [{ para: 'admin@bodega.test', asunto: 'Tu póliza renovada', cuerpo: 'Hola, ¿cómo estás?\r\nAcá va la póliza.' }])

      const [envio] = await envios(tx)
      assert.equal(envio?.policy_id, m.renovada)
      assert.equal(envio.reason, 'RENOVACION')
      assert.equal(envio.channel, 'EMAIL')
      assert.equal(envio.recipient, 'admin@bodega.test')
      assert.equal(resultado.hiloId, envio.email_thread_id)

      const [hilo] = await tx<{ party_id: string | null; linked_by_user_id: string | null }[]>`
        select party_id, linked_by_user_id from communication.email_thread where id = ${envio.email_thread_id}`
      assert.equal(hilo?.party_id, m.bodega, 'el mail queda en la ficha del tomador')
      assert.notEqual(hilo.linked_by_user_id, null, 'vinculado por quien lo envió')
      assert.deepEqual(gmail.etiquetados, [{ hilo: 'hilo-enviado-1', poner: [ETIQUETA], sacar: [] }])

      const porPoliza = await enviosDePolizasCon(tx, principal(MJC), [m.renovada, m.sinCompletar])
      const [visto] = porPoliza.get(m.renovada) ?? []
      assert.equal(visto?.canal, 'EMAIL')
      assert.equal(visto.por, 'Victoria González')
      assert.equal(visto.para, 'admin@bodega.test')
      assert.equal(visto.hiloId, envio.email_thread_id)
      assert.equal(porPoliza.has(m.sinCompletar), false)

      const otraVez = await prepararMailDeRenovacionCon(dependencias(tx, new GmailDePrueba(VGV)), principal(VGV), m.renovada)
      assert.equal(otraVez.estado === 'LISTO' ? otraVez.envios.length : -1, 1)
    })
  })

  it('el mail a una persona que es contacto de una empresa queda en la ficha de la persona', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const gmail = new GmailDePrueba(VGV)
      const resultado = await enviarMailDeRenovacionCon(dependencias(tx, gmail), principal(VGV), {
        polizaId: m.deAna,
        para: 'ana@bodega.test',
        asunto: 'Tu póliza renovada',
        cuerpo: 'Hola, Ana.',
      })
      assert.equal(resultado.estado, 'ENVIADO')
      const [hilo] = await tx<{ party_id: string }[]>`
        select t.party_id from communication.email_thread t
        join communication.policy_delivery d on d.email_thread_id = t.id
        where d.policy_id = ${m.deAna}`
      assert.equal(hilo?.party_id, m.ana, 'no en la de Bodega, adonde llevaría su dirección')
    })
  })

  it('no envía a una dirección que no es un mail, ni una póliza sin completar, ni sin el permiso de Gmail', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const gmail = new GmailDePrueba(VGV)
      const pedido = { polizaId: m.renovada, para: 'admin@bodega.test', asunto: 'Asunto', cuerpo: 'Cuerpo' }
      const enviar = (cambios: Partial<Omit<typeof pedido, 'para'>> & { para?: string | string[] }, quien = VGV) =>
        enviarMailDeRenovacionCon(dependencias(tx, gmail), principal(quien), { ...pedido, ...cambios })

      assert.deepEqual(await enviar({ para: 'ana' }), { estado: 'DESTINATARIO' })
      assert.deepEqual(await enviar({ para: [] }), { estado: 'DESTINATARIO' })
      assert.deepEqual(await enviar({ para: ['admin@bodega.test', 'Ana <ana@bodega.test>'] }), { estado: 'DESTINATARIO' })
      assert.deepEqual(await enviar({ para: Array.from({ length: 11 }, (_, i) => `x${String(i)}@bodega.test`) }), { estado: 'DESTINATARIO' })
      assert.deepEqual(await enviar({ polizaId: m.sinCompletar }), { estado: 'INCOMPLETA' })
      assert.deepEqual(await enviar({ asunto: 'Dos\nlíneas' }), { estado: 'TEXTO' })
      assert.deepEqual(await enviar({ cuerpo: '   ' }), { estado: 'TEXTO' })
      assert.deepEqual(await enviar({}, MJC), { estado: 'SIN_CONECTAR' })

      await tx`update communication.mailbox set scopes = '{}' where email_address = ${VGV}`
      assert.deepEqual(await enviar({}), { estado: 'RECONECTAR' }, 'conectado antes del permiso para enviar')
      assert.deepEqual(gmail.enviados, [])
      assert.deepEqual(await envios(tx), [])
    })
  })

  it('va a varios destinatarios, también uno que escribió quien envía, y lo registra con todos', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const gmail = new GmailDePrueba(VGV)
      const resultado = await enviarMailDeRenovacionCon(dependencias(tx, gmail), principal(VGV), {
        polizaId: m.renovada,
        para: ['admin@bodega.test', ' Ana@Bodega.test', 'admin@bodega.test'],
        asunto: 'Asunto',
        cuerpo: 'Cuerpo',
      })
      assert.equal(resultado.estado, 'ENVIADO')
      assert.equal(gmail.enviados[0]?.para, 'admin@bodega.test, ana@bodega.test')
      assert.deepEqual((await envios(tx)).map((e) => e.recipient), ['admin@bodega.test, ana@bodega.test'])
    })
  })

  it('si Gmail falla no registra nada: avisa si pudo haber salido, y si cortó el permiso pide reconectar', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const gmail = new GmailDePrueba(VGV)
      const pedido = { polizaId: m.renovada, para: 'admin@bodega.test', asunto: 'Asunto', cuerpo: 'Cuerpo' }

      gmail.falloAlEnviar = new ErrorDeGoogle('enviar', 400)
      assert.deepEqual(await enviarMailDeRenovacionCon(dependencias(tx, gmail), principal(VGV), pedido), { estado: 'ERROR' })
      gmail.falloAlEnviar = new ErrorDeGoogle('enviar', 503)
      assert.deepEqual(await enviarMailDeRenovacionCon(dependencias(tx, gmail), principal(VGV), pedido), { estado: 'INCIERTO' })
      gmail.falloAlEnviar = new TypeError('fetch failed')
      assert.deepEqual(await enviarMailDeRenovacionCon(dependencias(tx, gmail), principal(VGV), pedido), { estado: 'INCIERTO' })
      gmail.falloAlEnviar = new PermisoRevocado()
      assert.deepEqual(await enviarMailDeRenovacionCon(dependencias(tx, gmail), principal(VGV), pedido), { estado: 'RECONECTAR' })
      assert.deepEqual(await envios(tx), [])
      const [casilla] = await tx<{ status: string }[]>`select status from communication.mailbox where email_address = ${VGV}`
      assert.equal(casilla?.status, 'RECONNECT')
    })
  })
})

/** El Drive de Victoria: ve la póliza renovada (un PDF que puede compartir) y la de Ana es un documento de Google. */
const driveDeVictoria = (): DriveDePrueba => {
  const drive = new DriveDePrueba()
  drive.archivos.set('sintetico', { nombre: 'Póliza SIN-2027.pdf', tipo: 'application/pdf', tamano: 9, puedeCompartir: true, contenido: '%PDF-1.7' })
  drive.archivos.set('ana', { nombre: 'Póliza de Ana', tipo: 'application/vnd.google-apps.document', tamano: null, puedeCompartir: false, contenido: '' })
  return drive
}

const conPermisoDeDrive = async (tx: postgres.TransactionSql): Promise<void> => {
  await tx`update communication.mailbox set scopes = ${[PERMISO_DE_GMAIL, PERMISO_DE_DRIVE]}::text[] where email_address = ${VGV}`
}

describe('La póliza renovada adjunta o compartida en Drive (D-0092)', () => {
  it('ofrece adjuntarla y compartirla sólo con el permiso de Drive y si es un archivo que la cuenta ve', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const drive = driveDeVictoria()
      const sinPermiso = await prepararMailDeRenovacionCon(dependencias(tx, new GmailDePrueba(VGV), drive), principal(VGV), m.renovada)
      assert.deepEqual(sinPermiso.estado === 'LISTO' ? [sinPermiso.adjunto, sinPermiso.compartir] : null, [
        { disponible: false, motivo: 'RECONECTAR' },
        { disponible: false, motivo: 'RECONECTAR' },
      ])

      await conPermisoDeDrive(tx)
      const mail = await prepararMailDeRenovacionCon(dependencias(tx, new GmailDePrueba(VGV), drive), principal(VGV), m.renovada)
      assert.equal(mail.estado, 'LISTO')
      assert.deepEqual(mail.compartir, { disponible: true })
      assert.equal(mail.adjunto?.disponible, true)
      assert.equal(mail.adjunto.nombre, 'Póliza SIN-2027.pdf')
      assert.equal(mail.adjunto.tamano, 9)
      assert.ok(mail.cuerpo.includes(mail.adjunto.parrafoDelEnlace), 'el modal encuentra el párrafo del enlace para cambiarlo')
      assert.equal(mail.adjunto.parrafoDelAdjunto, 'Te enviamos la póliza adjunta a este correo.')

      const documento = await prepararMailDeRenovacionCon(dependencias(tx, new GmailDePrueba(VGV), drive), principal(VGV), m.deAna)
      assert.deepEqual(documento.estado === 'LISTO' ? [documento.adjunto, documento.compartir] : null, [
        { disponible: false, motivo: 'NO_ES_ARCHIVO' },
        { disponible: false, motivo: 'NO_PUEDE_COMPARTIR' },
      ])

      drive.archivos.delete('sintetico')
      const sinAcceso = await prepararMailDeRenovacionCon(dependencias(tx, new GmailDePrueba(VGV), drive), principal(VGV), m.renovada)
      assert.deepEqual(sinAcceso.estado === 'LISTO' ? sinAcceso.adjunto : null, { disponible: false, motivo: 'SIN_ACCESO' })

      const pago = await prepararMailDePagoCon(dependencias(tx, new GmailDePrueba(VGV), drive), principal(VGV), m.renovada, 1, '2026-12-11')
      assert.deepEqual(pago.estado === 'LISTO' ? [pago.adjunto, pago.compartir] : null, [null, null], 'el recordatorio de pago no la ofrece')
    })
  })

  it('adjunta la póliza bajada de Drive y la comparte con el destinatario', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await conPermisoDeDrive(tx)
      const gmail = new GmailDePrueba(VGV)
      const drive = driveDeVictoria()
      const resultado = await enviarMailDeRenovacionCon(dependencias(tx, gmail, drive), principal(VGV), {
        polizaId: m.renovada,
        para: 'admin@bodega.test',
        asunto: 'Tu póliza renovada',
        cuerpo: 'Te enviamos la póliza adjunta a este correo.',
        adjuntar: true,
        compartir: true,
      })
      assert.equal(resultado.estado, 'ENVIADO')
      assert.deepEqual(gmail.enviados[0]?.adjuntos, [{ nombre: 'Póliza SIN-2027.pdf', tipo: 'application/pdf', contenido: '%PDF-1.7' }])
      assert.equal(gmail.enviados[0].cuerpo, 'Te enviamos la póliza adjunta a este correo.')
      assert.deepEqual(drive.compartidos, [{ id: 'sintetico', email: 'admin@bodega.test' }])
      assert.deepEqual(drive.conEnlace, [])
      assert.equal((await envios(tx)).length, 1)
    })
  })

  it('la comparte con cada destinatario y con cualquiera que tenga el enlace', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await conPermisoDeDrive(tx)
      const drive = driveDeVictoria()
      const pedido = { polizaId: m.renovada, para: ['admin@bodega.test', 'ana@bodega.test'], asunto: 'Asunto', cuerpo: 'Cuerpo' }
      const enviar = (cambios: { compartir?: boolean; publico?: boolean }) =>
        enviarMailDeRenovacionCon(dependencias(tx, new GmailDePrueba(VGV), drive), principal(VGV), { ...pedido, ...cambios })

      assert.equal((await enviar({ publico: true })).estado, 'ENVIADO')
      assert.deepEqual([drive.compartidos, drive.conEnlace], [[], ['sintetico']], 'sólo con el enlace')
      assert.equal((await enviar({ compartir: true, publico: true })).estado, 'ENVIADO')
      assert.deepEqual(drive.compartidos, [
        { id: 'sintetico', email: 'admin@bodega.test' },
        { id: 'sintetico', email: 'ana@bodega.test' },
      ])
      assert.deepEqual(drive.conEnlace, ['sintetico', 'sintetico'])
    })
  })

  it('si no puede bajarla o compartirla, el mail no sale', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const gmail = new GmailDePrueba(VGV)
      const drive = driveDeVictoria()
      const pedido = { polizaId: m.renovada, para: 'admin@bodega.test', asunto: 'Asunto', cuerpo: 'Cuerpo' }
      const enviar = (cambios: { adjuntar?: boolean; compartir?: boolean; publico?: boolean; polizaId?: string }) =>
        enviarMailDeRenovacionCon(dependencias(tx, gmail, drive), principal(VGV), { ...pedido, ...cambios })

      assert.deepEqual(await enviar({ adjuntar: true }), { estado: 'ADJUNTO' }, 'sin el permiso de Drive')
      assert.deepEqual(await enviar({ compartir: true }), { estado: 'COMPARTIR' }, 'sin el permiso de Drive')
      assert.deepEqual(await enviar({ publico: true }), { estado: 'COMPARTIR' }, 'sin el permiso de Drive')
      await conPermisoDeDrive(tx)
      await tx`update policy set drive_url = 'https://drive.google.com/file/d/ana/view' where id = ${m.renovada}`
      assert.deepEqual(await enviar({ adjuntar: true }), { estado: 'ADJUNTO' }, 'un documento de Google no se adjunta')
      await tx`update policy set drive_url = 'https://drive.google.com/file/d/sintetico/view' where id = ${m.renovada}`
      drive.falloAlCompartir = new ErrorDeGoogle('compartir en Drive', 400)
      assert.deepEqual(await enviar({ adjuntar: true, compartir: true }), { estado: 'COMPARTIR' }, 'el mail no es cuenta de Google')
      assert.deepEqual(gmail.enviados, [])
      assert.deepEqual(await envios(tx), [])

      drive.falloAlCompartir = null
      assert.equal((await enviar({})).estado, 'ENVIADO', 'sin las opciones va con el enlace, como siempre')
      assert.deepEqual(drive.compartidos, [])
    })
  })
})

/** La póliza renovada en tres cuotas: la 1 pagada, la 2 vencida y la 3 por vencer. */
const cuotas = async (tx: postgres.TransactionSql, poliza: string): Promise<void> => {
  const [vgv] = await tx<{ id: string }[]>`select id from app_user where email = ${VGV}`
  await tx`
    insert into policy_installment (policy_id, number, due_date, amount, paid_at, paid_by_user_id, updated_by_user_id)
    values (${poliza}, 1, '2026-11-10', 60022, now(), ${vgv?.id ?? null}, ${vgv?.id ?? null}),
           (${poliza}, 2, '2026-12-10', 60022, null, null, ${vgv?.id ?? null}),
           (${poliza}, 3, '2027-01-10', 60022, null, null, ${vgv?.id ?? null})`
}

const HOY = '2026-12-11'

describe('El recordatorio de pago por mail', () => {
  it('precarga el texto de la cuota y avisa de las otras vencidas', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await cuotas(tx, m.renovada)
      const mail = await prepararMailDePagoCon(dependencias(tx, new GmailDePrueba(VGV)), principal(VGV), m.renovada, 3, HOY)
      assert.equal(mail.estado, 'LISTO')
      assert.equal(mail.asunto, 'Recordatorio de pago: cuota 3 de tu póliza n.º SIN-2027')
      assert.match(mail.cuerpo, /^Hola, Bodega Sintética SA:\n/)
      assert.match(mail.cuerpo, /la próxima cuota de tu seguro de Integral de comercio \(póliza SIN-2027 - Aseguradora Sintética\):/)
      assert.match(mail.cuerpo, /• Cuota: 3 de 3\n• Vencimiento: 10\/01\/2027\n• Importe: \$ 60\.022,00\n/)
      assert.deepEqual(mail.cuota, {
        numero: 3,
        total: 3,
        vencimiento: '2027-01-10',
        estimada: false,
        atrasadas: [{ numero: 2, vencimiento: '2026-12-10' }],
      })
      assert.deepEqual(mail.destinatarios, ['admin@bodega.test'])

      const vencida = await prepararMailDePagoCon(dependencias(tx, new GmailDePrueba(VGV)), principal(VGV), m.renovada, 2, HOY)
      assert.match(vencida.estado === 'LISTO' ? vencida.cuerpo : '', /la cuota pendiente de tu seguro/)
      assert.deepEqual(await prepararMailDePagoCon(dependencias(tx, new GmailDePrueba(VGV)), principal(VGV), m.renovada, 1, HOY), { estado: 'PAGADA' })
      assert.deepEqual(await prepararMailDePagoCon(dependencias(tx, new GmailDePrueba(VGV)), principal(VGV), m.renovada, 7, HOY), { estado: 'INEXISTENTE' })
      assert.deepEqual(await prepararMailDePagoCon(dependencias(tx, new GmailDePrueba(VGV)), principal(VGV), m.renovada, 0, HOY), { estado: 'INEXISTENTE' })

      const propuesta = await prepararMailDePagoCon(dependencias(tx, new GmailDePrueba(VGV)), principal(VGV), m.sinCompletar, 1, HOY)
      assert.equal(propuesta.estado === 'LISTO' ? propuesta.cuota?.estimada : null, true, 'sin cuotas guardadas, el importe es estimado')
    })
  })

  it('envía el recordatorio, lo registra por cuota y no lo mezcla con la renovación', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await cuotas(tx, m.renovada)
      const gmail = new GmailDePrueba(VGV)
      const pedido = { polizaId: m.renovada, para: 'admin@bodega.test', asunto: 'Recordatorio de pago', cuerpo: 'Hola.', cuota: 3 }
      const resultado = await enviarMailDePagoCon(dependencias(tx, gmail), principal(VGV), pedido)
      assert.equal(resultado.estado, 'ENVIADO')

      const filas = await tx<{ reason: string; installment_number: number | null; email_thread_id: string | null }[]>`
        select reason, installment_number, email_thread_id from communication.policy_delivery`
      assert.deepEqual([...filas], [{ reason: 'PAGO', installment_number: 3, email_thread_id: resultado.hiloId }])
      const [visto] = (await enviosDePolizasCon(tx, principal(MJC), [m.renovada])).get(m.renovada) ?? []
      assert.equal(visto?.motivo, 'PAGO')
      assert.equal(visto.cuota, 3)

      const envios = async (cuota: number) => {
        const mail = await prepararMailDePagoCon(dependencias(tx, new GmailDePrueba(VGV)), principal(VGV), m.renovada, cuota, HOY)
        return mail.estado === 'LISTO' ? mail.envios.length : -1
      }
      assert.equal(await envios(3), 1)
      assert.equal(await envios(2), 0, 'cada cuota con sus recordatorios')
      const renovacion = await prepararMailDeRenovacionCon(dependencias(tx, new GmailDePrueba(VGV)), principal(VGV), m.renovada)
      assert.equal(renovacion.estado === 'LISTO' ? renovacion.envios.length : -1, 0)

      assert.deepEqual(await enviarMailDePagoCon(dependencias(tx, gmail), principal(VGV), { ...pedido, cuota: 1 }), { estado: 'PAGADA' })
      assert.deepEqual(await enviarMailDePagoCon(dependencias(tx, gmail), principal(VGV), { ...pedido, cuota: 9 }), { estado: 'INEXISTENTE' })
      assert.equal(gmail.enviados.length, 1)
    })
  })
})

const FIRMA = '<div><img src="https://ci3.googleusercontent.com/logo.png" alt="Del Campo"><br>Victoria González<br>Cel: 2610000000<br><a href="http://www.delcamposeguros.com">www.delcamposeguros.com</a></div>'

describe('La firma de Gmail de quien envía', () => {
  it('va debajo del texto, que cierra con «Saludos,», y el mail sale en texto y en HTML', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const gmail = new GmailDePrueba(VGV)
      gmail.firmaDeGmail = FIRMA
      const mail = await prepararMailDeRenovacionCon(dependencias(tx, gmail), principal(VGV), m.renovada)
      assert.equal(mail.estado, 'LISTO')
      assert.deepEqual(mail.de, [{ direccion: VGV, nombre: '', firma: FIRMA }])
      assert.match(mail.cuerpo, /respondé este correo\.\n\nSaludos,$/, 'sin el nombre: lo trae la firma')
      assert.equal(mail.cierre, 'Victoria González\nDel Campo Broker')

      const resultado = await enviarMailDeRenovacionCon(dependencias(tx, gmail), principal(VGV), {
        polizaId: m.renovada,
        para: 'admin@bodega.test',
        asunto: 'Tu póliza renovada',
        cuerpo: 'Hola <Bodega> & cía:\nhttps://drive.google.com/file/d/sintetico/view\n\nSaludos,',
        conFirma: true,
      })
      assert.equal(resultado.estado, 'ENVIADO')
      const [enviado] = gmail.enviados
      assert.equal(
        enviado?.cuerpo,
        'Hola <Bodega> & cía:\r\nhttps://drive.google.com/file/d/sintetico/view\r\n\r\nSaludos,\r\n\r\nVictoria González\r\nCel: 2610000000\r\nwww.delcamposeguros.com',
      )
      assert.match(enviado.html ?? '', /^<div dir="ltr">Hola &lt;Bodega&gt; &amp; cía:<br>/, 'lo escrito no se toma como HTML')
      assert.match(enviado.html ?? '', /<a href="https:\/\/drive\.google\.com\/file\/d\/sintetico\/view">/)
      assert.ok((enviado.html ?? '').includes(`<div dir="ltr" class="gmail_signature">${FIRMA}</div>`))
    })
  })

  it('sin firma de Gmail, o si no se puede leer, el texto cierra con el nombre', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const gmail = new GmailDePrueba(VGV)
      gmail.falloAlLeerAlias = new ErrorDeGoogle('alias', 503)
      const mail = await prepararMailDePagoCon(dependencias(tx, gmail), principal(VGV), m.sinCompletar, 1)
      assert.deepEqual(mail.estado === 'LISTO' ? mail.de : 'no', [{ direccion: VGV, nombre: '', firma: null }])
      assert.match(mail.estado === 'LISTO' ? mail.cuerpo : '', /Saludos,\nVictoria González\nDel Campo Broker$/)

      // Preparado con firma, que después se borró en Gmail: el nombre va igual.
      gmail.falloAlLeerAlias = null
      const pedido = { polizaId: m.renovada, para: 'admin@bodega.test', asunto: 'Asunto', cuerpo: 'Hola.\n\nSaludos,', conFirma: true }
      assert.equal((await enviarMailDeRenovacionCon(dependencias(tx, gmail), principal(VGV), pedido)).estado, 'ENVIADO')
      assert.deepEqual(gmail.enviados, [{ para: 'admin@bodega.test', asunto: 'Asunto', cuerpo: 'Hola.\r\n\r\nSaludos,\r\nVictoria González\r\nDel Campo Broker' }])
    })
  })
})

const INFO = 'info@delcamposeguros.com'

describe('Los alias de Gmail de quien envía', () => {
  it('ofrece la dirección predeterminada primero, con su firma, y la propia después', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const gmail = new GmailDePrueba(VGV)
      gmail.firmaDeGmail = FIRMA
      gmail.otrosAlias = [{ direccion: INFO, nombre: 'Del Campo Broker', predeterminado: true, firma: ' ' }]
      const mail = await prepararMailDeRenovacionCon(dependencias(tx, gmail), principal(VGV), m.renovada)
      assert.deepEqual(mail.estado === 'LISTO' ? mail.de : 'no', [
        { direccion: INFO, nombre: 'Del Campo Broker', firma: null },
        { direccion: VGV, nombre: '', firma: FIRMA },
      ])
      // El texto es el de la predeterminada, que no tiene firma: cierra con el nombre.
      assert.match(mail.estado === 'LISTO' ? mail.cuerpo : '', /Saludos,\nVictoria González\nDel Campo Broker$/)
    })
  })

  it('envía desde el alias elegido, con su nombre y su firma; uno que no es de la casilla no sale', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const gmail = new GmailDePrueba(VGV)
      gmail.otrosAlias = [{ direccion: INFO, nombre: 'Del Campo Broker', predeterminado: false, firma: '<b>Equipo</b>' }]
      const pedido = { polizaId: m.renovada, para: 'admin@bodega.test', asunto: 'Asunto', cuerpo: 'Hola.\n\nSaludos,', conFirma: true }

      assert.deepEqual(await enviarMailDeRenovacionCon(dependencias(tx, gmail), principal(VGV), { ...pedido, de: 'otro@delcamposeguros.com' }), {
        estado: 'REMITENTE',
      })
      assert.equal(gmail.enviados.length, 0)

      assert.equal((await enviarMailDeRenovacionCon(dependencias(tx, gmail), principal(VGV), { ...pedido, de: 'INFO@delcamposeguros.com' })).estado, 'ENVIADO')
      assert.deepEqual(gmail.remitentes, [`Del Campo Broker <${INFO}>`])
      assert.ok((gmail.enviados[0]?.html ?? '').includes('<div dir="ltr" class="gmail_signature"><b>Equipo</b></div>'))

      // Sin elegir, sale de la predeterminada: la propia, que no tiene firma, con el nombre de quien envía.
      assert.equal((await enviarMailDeRenovacionCon(dependencias(tx, gmail), principal(VGV), pedido)).estado, 'ENVIADO')
      assert.equal(gmail.remitentes[1], `Victoria González <${VGV}>`)

      // Si no se pueden leer los alias, no sale desde uno: no se puede confirmar que sea de la casilla.
      gmail.falloAlLeerAlias = new ErrorDeGoogle('alias', 503)
      assert.deepEqual(await enviarMailDeRenovacionCon(dependencias(tx, gmail), principal(VGV), { ...pedido, de: INFO }), { estado: 'ERROR' })
      assert.equal(gmail.enviados.length, 2)
    })
  })
})

const NUMERO = '800000000000001'

interface Enviado {
  readonly to: string
  readonly template: TemplateMessage
}

const whatsapp = (outcome: SendOutcome, enviados: Enviado[]): EnvioConfigurado => ({
  phoneNumberId: NUMERO,
  send: () => Promise.reject(new Error('desde la fila no sale texto libre')),
  sendTemplate: (to, template) => {
    enviados.push({ to, template })
    return Promise.resolve(outcome)
  },
})

let wamids = 0
const aceptado = (): SendOutcome => ({ kind: 'accepted', wamid: `wamid.SINT-PLANTILLA-${String((wamids += 1))}` })
const CLAVE_DEL_MODAL = '6f0c4a7e-1d2b-4c3d-8e9f-0a1b2c3d4e5f'

describe('La póliza renovada por WhatsApp', () => {
  it('precarga la plantilla con los datos de la póliza y ofrece los teléfonos del tomador', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const w = await prepararWhatsappDeRenovacionCon(tx, principal(VGV), whatsapp(aceptado(), []), m.renovada)
      assert.equal(w.estado, 'LISTO')
      assert.deepEqual(w.telefonos, [
        { waId: '5492614250101', mostrado: '+54 9 2614250101' },
        { waId: '5492615550101', mostrado: '+54 9 2615550101' },
      ], 'el principal primero; ni el que no tiene característica ni el de su contacto')
      assert.equal(w.descartados, 1)
      assert.deepEqual(
        w.variables.map((v) => [v.valor, v.editable]),
        [
          ['Bodega Sintética SA', true],
          ['integral de comercio', false],
          ['Aseguradora Sintética', false],
          ['SIN-2027', false],
          ['01/12/2026', false],
          ['01/12/2027', false],
          ['https://drive.google.com/file/d/sintetico/view', false],
          ['Victoria González', false],
        ],
      )
      assert.equal(w.partes[0], 'Hola ')
      assert.equal(w.partes[1], 1)
      assert.deepEqual(w.envios, [])

      assert.deepEqual(await prepararWhatsappDeRenovacionCon(tx, principal(VGV), whatsapp(aceptado(), []), m.sinCompletar), { estado: 'INCOMPLETA' })
      assert.deepEqual(await prepararWhatsappDeRenovacionCon(tx, principal(VGV), null, m.renovada), { estado: 'SIN_CONFIGURAR' })
      // Sin su nombre cargado, quien envía lo escribe.
      const sinNombre = await prepararWhatsappDeRenovacionCon(tx, principal(MJC), whatsapp(aceptado(), []), m.renovada)
      assert.deepEqual(sinNombre.estado === 'LISTO' ? sinNombre.variables.at(-1) : null, { numero: 8, etiqueta: 'Quién envía', valor: '', editable: true })
    })
  })

  it('envía la plantilla, la deja en la conversación y la registra una sola vez', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const enviados: Enviado[] = []
      const envio = whatsapp(aceptado(), enviados)
      // Lo que no es editable se toma de la póliza, aunque el navegador mande otra cosa.
      const pedido = { polizaId: m.renovada, para: '5492615550101', clave: CLAVE_DEL_MODAL, valores: { 1: '  Equipo de\nBodega ', 3: 'Otra' } }
      assert.deepEqual(await enviarWhatsappDeRenovacionCon(tx, principal(VGV), envio, pedido), { estado: 'ENVIADO' })
      assert.deepEqual(enviados, [
        {
          to: '5492615550101',
          template: {
            name: 'poliza_renovada',
            language: 'es_AR',
            parameters: [
              'Equipo de Bodega',
              'integral de comercio',
              'Aseguradora Sintética',
              'SIN-2027',
              '01/12/2026',
              '01/12/2027',
              'https://drive.google.com/file/d/sintetico/view',
              'Victoria González',
            ],
          },
        },
      ])

      const [mensaje] = await tx<{ id: string; waId: string; body: string; wamid: string }[]>`
        select id, wa_id as "waId", body, wamid from communication.message where direction = 'outbound'`
      assert.equal(mensaje?.waId, '5492615550101')
      assert.ok(mensaje.body.startsWith('Hola Equipo de Bodega 👋 ¡Tu póliza de integral de comercio con Aseguradora Sintética ya está renovada!'))
      assert.ok(mensaje.body.endsWith('Victoria González, de Del Campo Broker'))
      const [intento] = await tx<{ autor: string }[]>`
        select u.email as autor from communication.outbound_attempt a join app_user u on u.id = a.sent_by_user_id`
      assert.equal(intento?.autor, VGV)

      // El mismo pedido otra vez (doble clic): no sale de nuevo ni se registra dos veces.
      assert.deepEqual(await enviarWhatsappDeRenovacionCon(tx, principal(VGV), envio, pedido), { estado: 'ENVIADO' })
      assert.equal(enviados.length, 1)
      // La misma clave a otro teléfono no es el mismo envío: no sale ni se registra a nombre de ese teléfono.
      assert.deepEqual(await enviarWhatsappDeRenovacionCon(tx, principal(VGV), envio, { ...pedido, para: '5492614250101' }), { estado: 'REPETIDO' })
      assert.equal(enviados.length, 1)
      const filas = await tx<{ channel: string; recipient: string; reason: string; mensaje: string | null }[]>`
        select channel, recipient, reason, whatsapp_message_id::text as mensaje from communication.policy_delivery`
      assert.deepEqual([...filas], [{ channel: 'WHATSAPP', recipient: '+5492615550101', reason: 'RENOVACION', mensaje: mensaje.id }])

      const [visto] = (await enviosDePolizasCon(tx, principal(MJC), [m.renovada])).get(m.renovada) ?? []
      assert.equal(visto?.canal, 'WHATSAPP')
      assert.equal(visto.por, 'Victoria González')
      assert.equal(visto.conversacionId, Number(mensaje.id))
      assert.equal(visto.entrega, null)
      await tx`
        insert into communication.outbound_status (wamid, status, status_at)
        values (${mensaje.wamid}, 'read', now())`
      const [leido] = (await enviosDePolizasCon(tx, principal(MJC), [m.renovada])).get(m.renovada) ?? []
      assert.equal(leido?.entrega, 'read')

      const otraVez = await prepararWhatsappDeRenovacionCon(tx, principal(VGV), envio, m.renovada)
      assert.equal(otraVez.estado === 'LISTO' ? otraVez.envios.length : -1, 1)
    })
  })

  it('ofrece compartir la póliza en Drive con el mail principal o con el enlace, y si no puede no envía', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const drive = driveDeVictoria()
      const deps = dependencias(tx, new GmailDePrueba(VGV), drive)
      const sinPermiso = await prepararWhatsappDeRenovacionCon(tx, principal(VGV), whatsapp(aceptado(), []), m.renovada, deps)
      assert.deepEqual(sinPermiso.estado === 'LISTO' ? sinPermiso.compartir : null, {
        mail: 'admin@bodega.test',
        ofrecido: { disponible: false, motivo: 'RECONECTAR' },
      })

      const enviados: Enviado[] = []
      const pedido = { polizaId: m.renovada, para: '5492615550101', clave: CLAVE_DEL_MODAL, valores: { 1: 'Bodega' }, compartir: true, publico: true }
      assert.deepEqual(await enviarWhatsappDeRenovacionCon(tx, principal(VGV), whatsapp(aceptado(), enviados), pedido, deps), { estado: 'COMPARTIR' })
      assert.deepEqual(enviados, [], 'sin el permiso de Drive no sale')

      await conPermisoDeDrive(tx)
      const w = await prepararWhatsappDeRenovacionCon(tx, principal(VGV), whatsapp(aceptado(), []), m.renovada, deps)
      assert.deepEqual(w.estado === 'LISTO' ? w.compartir : null, { mail: 'admin@bodega.test', ofrecido: { disponible: true } })
      assert.deepEqual(await enviarWhatsappDeRenovacionCon(tx, principal(VGV), whatsapp(aceptado(), enviados), pedido, deps), { estado: 'ENVIADO' })
      assert.equal(enviados.length, 1)
      assert.deepEqual(drive.compartidos, [{ id: 'sintetico', email: 'admin@bodega.test' }])
      assert.deepEqual(drive.conEnlace, ['sintetico'])

      const pago = await prepararWhatsappDePagoCon(tx, principal(VGV), whatsapp(aceptado(), []), m.renovada, 1, '2026-12-11')
      assert.equal(pago.estado === 'LISTO' ? pago.compartir : undefined, null, 'el recordatorio de pago no la ofrece')
    })
  })

  it('no envía a un teléfono que no es del tomador, sin saludo ni sin la póliza completa', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const enviados: Enviado[] = []
      const envio = whatsapp(aceptado(), enviados)
      const pedido = { polizaId: m.renovada, para: '5492615550101', clave: CLAVE_DEL_MODAL, valores: { 1: 'Bodega' } }
      assert.deepEqual(await enviarWhatsappDeRenovacionCon(tx, principal(VGV), envio, { ...pedido, para: '5492615550202' }), { estado: 'DESTINATARIO' })
      assert.deepEqual(await enviarWhatsappDeRenovacionCon(tx, principal(VGV), envio, { ...pedido, valores: { 1: '  ' } }), { estado: 'TEXTO' })
      assert.deepEqual(await enviarWhatsappDeRenovacionCon(tx, principal(VGV), envio, { ...pedido, clave: 'otra' }), { estado: 'TEXTO' })
      assert.deepEqual(await enviarWhatsappDeRenovacionCon(tx, principal(VGV), envio, { ...pedido, polizaId: m.sinCompletar }), { estado: 'INCOMPLETA' })
      assert.deepEqual(await enviarWhatsappDeRenovacionCon(tx, principal(VGV), null, pedido), { estado: 'SIN_CONFIGURAR' })
      assert.deepEqual(enviados, [])
      assert.deepEqual(await envios(tx), [])
    })
  })

  it('si Meta lo rechaza o no confirma, no queda registrado como enviado', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const pedido = { polizaId: m.renovada, para: '5492615550101', clave: CLAVE_DEL_MODAL, valores: { 1: 'Bodega' } }
      const rechazado = await enviarWhatsappDeRenovacionCon(tx, principal(VGV), whatsapp({ kind: 'rejected', code: 132001, title: 'Template name does not exist' }, []), pedido)
      assert.deepEqual(rechazado, { estado: 'RECHAZADO', detalle: 'Template name does not exist' })
      const incierto = await enviarWhatsappDeRenovacionCon(
        tx,
        principal(VGV),
        whatsapp({ kind: 'unconfirmed', reason: 'la API no respondió a tiempo' }, []),
        { ...pedido, clave: '7a1d5b8f-2e3c-4d4e-9f0a-1b2c3d4e5f60' },
      )
      assert.deepEqual(incierto, { estado: 'INCIERTO' })
      assert.deepEqual(await envios(tx), [])
      const estados = await tx<{ state: string }[]>`select state from communication.outbound_attempt order by id`
      assert.deepEqual(estados.map((e) => e.state), ['rejected', 'unconfirmed'])
    })
  })
})

describe('El recordatorio de pago por WhatsApp', () => {
  it('precarga la cuota con el importe editable y la envía a nombre de quien la manda', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await cuotas(tx, m.renovada)
      const enviados: Enviado[] = []
      const envio = whatsapp(aceptado(), enviados)
      const w = await prepararWhatsappDePagoCon(tx, principal(MJC), envio, m.renovada, 3, HOY)
      assert.equal(w.estado, 'LISTO')
      assert.deepEqual(
        w.variables.map((v) => [v.valor, v.editable]),
        [
          ['Bodega Sintética SA', true],
          ['Integral de comercio', false],
          ['SIN-2027', false],
          ['Aseguradora Sintética', false],
          ['3', false],
          ['3', false],
          ['10-01', false],
          ['$ 60.022,00', true],
        ],
      )
      assert.deepEqual(w.cuota?.atrasadas, [{ numero: 2, vencimiento: '2026-12-10' }])
      assert.deepEqual(await prepararWhatsappDePagoCon(tx, principal(MJC), envio, m.renovada, 1, HOY), { estado: 'PAGADA' })
      assert.deepEqual(await prepararWhatsappDePagoCon(tx, principal(MJC), envio, m.renovada, 7, HOY), { estado: 'INEXISTENTE' })

      const pedido = { polizaId: m.renovada, para: '5492614250101', clave: CLAVE_DEL_MODAL, valores: { 1: 'Bodega', 8: '$ 61.000,00' }, cuota: 3 }
      assert.deepEqual(await enviarWhatsappDePagoCon(tx, principal(MJC), envio, pedido, HOY), { estado: 'ENVIADO' })
      assert.deepEqual(enviados.map((e) => [e.template.name, e.template.parameters.at(-1)]), [['recordatorio_de_pago', '$ 61.000,00']])
      const [fila] = await tx<{ reason: string; installment_number: number; recipient: string }[]>`
        select reason, installment_number, recipient from communication.policy_delivery`
      assert.deepEqual({ ...fila }, { reason: 'PAGO', installment_number: 3, recipient: '+5492614250101' })
      assert.deepEqual(
        await enviarWhatsappDePagoCon(tx, principal(MJC), envio, { ...pedido, cuota: 1, clave: '7a1d5b8f-2e3c-4d4e-9f0a-1b2c3d4e5f60' }, HOY),
        { estado: 'PAGADA' },
      )
    })
  })

  it('con link de pago, cambia a esa plantilla y exige una dirección web', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      await cuotas(tx, m.renovada)
      const enviados: Enviado[] = []
      const envio = whatsapp(aceptado(), enviados)
      const w = await prepararWhatsappDePagoCon(tx, principal(MJC), envio, m.renovada, 3, HOY)
      assert.equal(w.estado, 'LISTO')
      assert.deepEqual(w.conLink?.variable, { numero: 9, etiqueta: 'Link de pago', valor: '', editable: true })
      assert.ok(w.conLink.partes.includes(9))

      const pedido = {
        polizaId: m.renovada, para: '5492614250101', clave: CLAVE_DEL_MODAL, cuota: 3, conLink: true,
        valores: { 1: 'Bodega', 8: '$ 61.000,00', 9: 'pagar acá' },
      }
      assert.deepEqual(await enviarWhatsappDePagoCon(tx, principal(MJC), envio, pedido, HOY), { estado: 'LINK' })
      assert.equal(enviados.length, 0)
      const link = 'https://pagos.sintetico.test/cuota/3'
      assert.deepEqual(await enviarWhatsappDePagoCon(tx, principal(MJC), envio, { ...pedido, valores: { ...pedido.valores, 9: link } }, HOY), {
        estado: 'ENVIADO',
      })
      assert.deepEqual(enviados.map((e) => [e.template.name, e.template.parameters.at(-1)]), [['recordatorio_de_pago_link', link]])
    })
  })
})
