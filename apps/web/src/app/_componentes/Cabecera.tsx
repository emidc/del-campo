import type { BatchStamp } from '@del-campo/api'
import { avisosPendientes, batchLabel, cargasSinLeer, copiarCorreoAlUsar, veComisiones } from '@del-campo/api'
import Link from 'next/link'
import { after } from 'next/server'
import { Suspense } from 'react'
import type { ReactNode } from 'react'

import { perfilPropio, requireAdmitted } from '@/lib/sesion'

import { Navegacion } from './Navegacion'
import { Retrato } from './Retrato'

export function Logo() {
  return (
    <Link className="logo" href="/inicio" aria-label="Broker OS · Del Campo, ir al inicio">
      <span className="logo__d">D</span>
      <span className="logo__texto">
        <b>BROKER OS</b>
        <span>Del Campo · Gestión de riesgos</span>
      </span>
    </Link>
  )
}

/** El buscador de la barra: lleva a Clientes con el texto como filtro. Funciona sin JavaScript. */
export function AccesoABuscar() {
  return (
    <form className="superior__buscar" method="get" action="/clientes" role="search">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="11" cy="11" r="6.5" />
        <path d="M16 16l4.5 4.5" />
      </svg>
      <label className="sr" htmlFor="buscar-clientes">
        Buscar clientes
      </label>
      <input
        id="buscar-clientes"
        name="q"
        type="search"
        placeholder="Buscar clientes por nombre, CUIT o DNI…"
        autoComplete="off"
      />
    </form>
  )
}

/** El segundo buscador de la barra: va a Buscar pólizas con el número. Funciona sin JavaScript. */
export function AccesoABuscarPoliza() {
  return (
    <form className="superior__buscar superior__buscar--poliza" method="get" action="/buscar" role="search">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="11" cy="11" r="6.5" />
        <path d="M16 16l4.5 4.5" />
      </svg>
      <label className="sr" htmlFor="buscar-poliza">
        Buscar póliza por número
      </label>
      <input
        id="buscar-poliza"
        name="poliza"
        type="search"
        placeholder="N.º de póliza…"
        autoComplete="off"
      />
    </form>
  )
}

/** El nombre y la foto guardados en Equipo; sin perfil, la barra muestra el correo. */
async function Persona({ email }: { readonly email: string }) {
  const perfil = await perfilPropio()
  if (perfil === null) return <span className="meta">{email}</span>
  return (
    <span className="persona superior__persona" title={perfil.email}>
      <Retrato usuario={perfil.userId} nombre={perfil.name} conFoto={perfil.hasPhoto} tamano={32} />
      <span className="superior__nombre">{perfil.hasDisplayName ? perfil.name : perfil.email}</span>
    </span>
  )
}

/**
 * T-0072: los mensajes sin responder cuyo aviso le llega a quien mira, y en Inicio las
 * cargas de Dot sin leer. Si una cuenta falla, la pantalla se ve igual, sin ese número.
 */
async function NavegacionConAvisos({ pie }: { readonly pie: ReactNode }) {
  const principal = await requireAdmitted()
  const [comunicacion, inicio, comisiones] = await Promise.all([
    avisosPendientes(principal).catch(() => 0),
    cargasSinLeer(principal).catch(() => 0),
    veComisiones(principal).catch(() => false),
  ])
  return <Navegacion avisos={{ comunicacion, inicio }} comisiones={comisiones} pie={pie} />
}

/**
 * El marco de todas las pantallas: barra superior y menú lateral, como en el prototipo.
 *
 * La fecha del lote sigue a la vista en todas las pantallas con datos, al pie del menú,
 * para que los resultados no aparenten ser datos en vivo de Zoho; cuando la base no declara
 * ningún lote, se dice eso mismo en vez de callar.
 *
 * El perfil y el número de avisos van cada uno en su `Suspense`: la pantalla se muestra sin
 * esperarlos, las dos consultas corren en paralelo y llegan apenas terminan.
 *
 * Después de mostrar la pantalla, copia el correo marcado del equipo (T-0073): en el plan
 * Hobby de Vercel el cron corre una vez por día, así que la copia habitual es ésta.
 */
export function Cabecera({ lote, email }: { readonly lote: BatchStamp; readonly email: string }) {
  after(() => copiarCorreoAlUsar())
  const pie = (
    <span className={lote.known ? 'lote' : 'lote lote--desconocido'}>
      {batchLabel(lote)}
      {lote.manifestPrefix === null ? null : ` · manifiesto ${lote.manifestPrefix}…`}
    </span>
  )
  return (
    <>
      <header className="superior">
        <Logo />
        <AccesoABuscar />
        <AccesoABuscarPoliza />
        <div className="superior__sesion">
          <Suspense fallback={<span className="meta">{email}</span>}>
            <Persona email={email} />
          </Suspense>
          <a className="boton boton--secundario boton--chico" href="/api/auth/logout">
            Salir
          </a>
        </div>
      </header>
      <Suspense fallback={<Navegacion pie={pie} />}>
        <NavegacionConAvisos pie={pie} />
      </Suspense>
    </>
  )
}
