// La póliza renovada y el recordatorio de pago por mail contra Postgres real, con datos sintéticos y un Gmail de
// mentira. Cada caso corre en una transacción revertida. Requiere DATABASE_URL.

import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, describe, it } from 'node:test'

import postgres from 'postgres'

import { cifrar } from '../correo/cifrado.ts'
import { PERMISO_DE_GMAIL } from '../correo/config.ts'
import { ErrorDeGoogle, PermisoRevocado } from '../correo/gmail.ts'
import type { Dependencias } from '../correo/sincronizar.ts'
import { GmailDePrueba } from '../correo/testing.ts'
import type { Principal } from '../session/admission.ts'
import { enviosDePolizasCon } from './mail.ts'
import { enviarMailDePagoCon, prepararMailDePagoCon } from './pago.ts'
import { enviarMailDeRenovacionCon, prepararMailDeRenovacionCon } from './renovacion.ts'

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
  await tx`insert into contact_point (party_id, channel, value, normalized_value) values (${ana}, 'EMAIL', 'ana@bodega.test', 'ana@bodega.test')`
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

const dependencias = (tx: postgres.TransactionSql, gmail: GmailDePrueba): Dependencias => ({
  sql: tx,
  clave: CLAVE,
  tokenDeAcceso: () => Promise.resolve('at'),
  gmail: () => gmail,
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
      assert.equal(mail.de, VGV)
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

  it('no envía a un mail que no es del tomador, ni una póliza sin completar, ni sin el permiso de Gmail', async () => {
    await descartable(async (tx) => {
      const m = await sembrar(tx)
      const gmail = new GmailDePrueba(VGV)
      const pedido = { polizaId: m.renovada, para: 'admin@bodega.test', asunto: 'Asunto', cuerpo: 'Cuerpo' }
      const enviar = (cambios: Partial<typeof pedido>, quien = VGV) =>
        enviarMailDeRenovacionCon(dependencias(tx, gmail), principal(quien), { ...pedido, ...cambios })

      assert.deepEqual(await enviar({ para: 'ana@bodega.test' }), { estado: 'DESTINATARIO' }, 'un contacto de la empresa')
      assert.deepEqual(await enviar({ para: 'otro@afuera.test' }), { estado: 'DESTINATARIO' })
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
      assert.equal(mail.firma, FIRMA)
      assert.match(mail.cuerpo, /respondé este correo\.\n\nSaludos,$/, 'sin el nombre: lo trae la firma')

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
      gmail.falloAlLeerFirma = new ErrorDeGoogle('firma', 503)
      const mail = await prepararMailDePagoCon(dependencias(tx, gmail), principal(VGV), m.sinCompletar, 1)
      assert.equal(mail.estado === 'LISTO' ? mail.firma : 'no', null)
      assert.match(mail.estado === 'LISTO' ? mail.cuerpo : '', /Saludos,\nVictoria González\nDel Campo Broker$/)

      // Preparado con firma, que después se borró en Gmail: el nombre va igual.
      gmail.falloAlLeerFirma = null
      const pedido = { polizaId: m.renovada, para: 'admin@bodega.test', asunto: 'Asunto', cuerpo: 'Hola.\n\nSaludos,', conFirma: true }
      assert.equal((await enviarMailDeRenovacionCon(dependencias(tx, gmail), principal(VGV), pedido)).estado, 'ENVIADO')
      assert.deepEqual(gmail.enviados, [{ para: 'admin@bodega.test', asunto: 'Asunto', cuerpo: 'Hola.\r\n\r\nSaludos,\r\nVictoria González\r\nDel Campo Broker' }])
    })
  })
})
