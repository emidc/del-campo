// Trae a Broker OS los medios de pago que hoy están en Zoho (Contactos y Cuentas): el CBU
// como débito y la tarjeta como crédito, con el número cifrado (ver
// packages/db/src/import/medios-de-pago-zoho.ts).
//
//   MEDIOS_DE_PAGO_DATABASE_URL=<base de destino> MEDIOS_DE_PAGO_KEY=<la misma que en Vercel> \
//   [MEDIOS_DE_PAGO_VINCULOS_URL=<base con party_source_link, si el destino no lo tiene>] \
//   node packages/api/src/clientes/medios-de-pago-zoho-cli.ts <Contactos_*.csv> <Cuentas_*.csv> --usuario=<correo> [--aplicar]
//
// Producción casi no tiene el vínculo cliente↔ID de Zoho: está en la base local de la
// importación. Con MEDIOS_DE_PAGO_VINCULOS_URL se lee de ahí, y sólo se usan los vínculos
// cuyo cliente existe en la base que se carga.
//
// `--usuario` es el integrante del equipo a cuyo nombre quedan cargados. Sin `--aplicar` no
// escribe nada: muestra qué haría. Con `--aplicar` carga todo en una sola transacción. Correrlo
// dos veces no duplica: lo que ya está (mismo cliente, tipo y cuatro últimos) se saltea.
//
// La clave tiene que ser la de producción: con otra, la app no puede mostrar los números. Si
// la base ya tiene medios de pago, se comprueba con uno de ellos antes de cargar.
//
// Nunca imprime un número. La salida son conteos; la lista para revisar (ID de Zoho, campo y
// motivo) va a un CSV en la carpeta temporal del sistema, nunca al repositorio.

import { writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { CampoDeMedio, EntidadZoho, FilaDeMedios } from '@del-campo/db'
import {
  aplicarMediosDePagoZoho,
  columnasDeMediosDePago,
  leerCsv,
  mediosExistentes,
  planificarMediosDePagoZoho,
  unNumeroCifrado,
  vinculosDeClientes,
} from '@del-campo/db'
import postgres from 'postgres'

import { cifrar, descifrar } from '../correo/cifrado.ts'
import { claveMediosDePago } from './medios-de-pago.ts'

const morir = (mensaje: string): never => {
  process.stderr.write(`✗ ${mensaje}\n`)
  process.exit(1)
}

const [rutaContactos, rutaCuentas] = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const aplicar = process.argv.includes('--aplicar')
const correo = process.argv.find((a) => a.startsWith('--usuario='))?.slice('--usuario='.length).trim().toLowerCase() ?? ''
const url = process.env.MEDIOS_DE_PAGO_DATABASE_URL ?? ''
if (rutaContactos === undefined || rutaCuentas === undefined || url === '' || correo === '') {
  morir('uso: MEDIOS_DE_PAGO_DATABASE_URL=... MEDIOS_DE_PAGO_KEY=... node packages/api/src/clientes/medios-de-pago-zoho-cli.ts <Contactos.csv> <Cuentas.csv> --usuario=<correo> [--aplicar]')
}
const clave = claveMediosDePago() ?? morir('falta MEDIOS_DE_PAGO_KEY: tiene que ser la misma que está en Vercel')

const filas: FilaDeMedios[] = []
for (const [entidad, ruta] of [['Contactos', rutaContactos], ['Cuentas', rutaCuentas]] as [EntidadZoho, string][]) {
  let columnas: Readonly<Record<CampoDeMedio, string>> | null = null
  for await (const fila of leerCsv(ruta)) {
    if (columnas === null) {
      // Si falta una columna se dice cuál, y qué encabezados parecidos hay; nunca un valor.
      const encontradas = columnasDeMediosDePago(Object.keys(fila))
      if (!encontradas.ok) {
        const parecidos = Object.keys(fila).filter((k) => /banco|cbu|tarjeta/i.test(k))
        morir(`${ruta} no tiene ${encontradas.faltan.join(', ')}. Encabezados parecidos: ${parecidos.join(', ') || 'ninguno'}`)
      } else columnas = encontradas.columnas
    }
    const c = columnas ?? morir('sin columnas')
    filas.push({
      entidad,
      zohoId: fila['ID de registro']?.trim() ?? '',
      banco: fila[c.banco] ?? '',
      cbu: fila[c.cbu] ?? '',
      tarjetaNumero: fila[c.tarjetaNumero] ?? '',
      tarjetaMarca: fila[c.tarjetaMarca] ?? '',
      tarjetaVencimiento: fila[c.tarjetaVencimiento] ?? '',
    })
  }
}

const conectar = (u: string): postgres.Sql => {
  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(u) || !u.includes('@')
  return postgres(u, { max: 1, ssl: local ? false : 'require', onnotice: () => undefined })
}
const sql = conectar(url)
const urlVinculos = process.env.MEDIOS_DE_PAGO_VINCULOS_URL ?? ''
const otra = urlVinculos === '' ? null : conectar(urlVinculos)

try {
  const [usuario] = await sql<{ id: string }[]>`select id::text as id from app_user where lower(email) = ${correo} and status = 'ACTIVE'`
  if (usuario === undefined) morir(`no hay un integrante activo con el correo ${correo}`)

  const muestra = await unNumeroCifrado(sql)
  if (muestra !== null) {
    try {
      descifrar(muestra, clave)
    } catch {
      morir('MEDIOS_DE_PAGO_KEY no es la clave con la que se cifraron los medios de pago de esta base')
    }
  }

  await sql.begin(async (tx) => {
    const enLaBase = new Set((await tx<{ id: string }[]>`select id::text as id from party`).map((p) => p.id))
    const clientes = new Map([...(await vinculosDeClientes(otra ?? tx))].filter(([, partyId]) => enLaBase.has(partyId)))
    const plan = planificarMediosDePagoZoho(filas, clientes, await mediosExistentes(tx))
    const porMotivo = new Map<string, number>()
    for (const r of plan.revisar) porMotivo.set(`${r.campo} ${r.motivo}`, (porMotivo.get(`${r.campo} ${r.motivo}`) ?? 0) + 1)
    const salida = join(tmpdir(), `medios-de-pago-zoho-revisar-${String(Date.now())}.csv`)
    writeFileSync(salida, ['entidad,zoho_id,campo,motivo', ...plan.revisar.map((r) => [r.entidad, r.zohoId, r.campo, r.motivo].join(','))].join('\n') + '\n')

    const n = String
    process.stdout.write(
      [
        `filas leídas de Zoho: ${n(filas.length)} (con CBU ${n(filas.filter((f) => f.cbu.trim() !== '').length)}, con tarjeta ${n(filas.filter((f) => f.tarjetaNumero.trim() !== '').length)})`,
        `clientes con ID de Zoho en la base: ${n(clientes.size)}${otra === null ? '' : ' (vínculos leídos de MEDIOS_DE_PAGO_VINCULOS_URL)'}`,
        `altas: ${n(plan.altas.length)} (débitos ${n(plan.altas.filter((a) => a.kind === 'DEBITO').length)}, tarjetas ${n(plan.altas.filter((a) => a.kind === 'CREDITO').length)}; sin banco ${n(plan.altas.filter((a) => a.bank === null).length)})`,
        `ya estaban en Broker OS: ${n(plan.yaCargados)}`,
        `repetidos en Zoho: ${n(plan.repetidos)}`,
        `a revisar: ${n(plan.revisar.length)}`,
        ...[...porMotivo].sort().map(([m, c]) => `  ${m}: ${n(c)}`),
        `lista para revisar: ${salida}`,
        '',
      ].join('\n'),
    )
    if (!aplicar) {
      process.stdout.write('dry run: no se escribió nada. Para cargar, repetir con --aplicar.\n')
      return
    }
    await aplicarMediosDePagoZoho(tx, plan.altas, usuario?.id ?? '', (numero) => cifrar(numero, clave))
    process.stdout.write(`✓ ${n(plan.altas.length)} medios de pago cargados. Abrí uno en la app y tocá Ver para confirmar que se leen.\n`)
  })
} finally {
  await sql.end()
  await otra?.end()
}
