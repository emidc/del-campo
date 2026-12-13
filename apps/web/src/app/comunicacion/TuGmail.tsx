import type { MiCasilla } from '@del-campo/api'
import { ETIQUETA_DE_CORREO } from '@del-campo/api'
import Link from 'next/link'

import { BotonEnviar } from '@/app/_componentes/BotonEnviar'
import { instante } from '@/lib/formato'

import { desconectarGmail } from './acciones'

const AVISOS: Readonly<Record<string, string>> = {
  conectado: 'Tu Gmail quedó conectado. En un momento aparecen los correos que ya tenían la etiqueta: recargá la página.',
  desconectado: 'Tu Gmail quedó desconectado. Lo que ya estaba guardado sigue en Broker OS.',
  quitado: 'El hilo se quitó de Broker OS.',
  cancelado: 'No se conectó: cancelaste el permiso en Google.',
  vencido: 'No se conectó: el pedido venció. Probá de nuevo.',
  'otra-cuenta': 'No se conectó: elegí en Google la misma cuenta con la que entrás a Broker OS.',
  'sin-permisos': 'No se conectó: hace falta aceptar el permiso que pide Google.',
  'sin-configurar': 'El correo todavía no está configurado en este entorno.',
  fallo: 'No se pudo conectar. Probá de nuevo en un rato.',
}

/** T-0073 — El estado del Gmail de quien mira, para conectarlo o desconectarlo. */
export function TuGmail({ casilla, aviso }: { readonly casilla: MiCasilla; readonly aviso: string | undefined }) {
  const mensaje = aviso === undefined ? undefined : AVISOS[aviso]
  if (!casilla.configurado && mensaje === undefined) return null

  const conectar = (texto: string) => (
    <a className="boton boton--chico" href="/api/correo/google/conectar">
      {texto}
    </a>
  )

  return (
    <section className="tarjeta" aria-label="Tu Gmail">
      {mensaje === undefined ? null : <p className="estado">{mensaje}</p>}
      {casilla.configurado && casilla.estado === 'ACTIVE' && !casilla.puedeEtiquetar ? (
        <div className="fila">
          <p className="estado estado--aviso">
            Reconectá tu Gmail una vez: Broker OS ahora pone la etiqueta «{ETIQUETA_DE_CORREO}» a lo que guardás desde acá y se la saca
            a lo que se quita. Google te va a pedir permiso para leer, redactar y enviar; Broker OS no envía ni borra nada sin que
            toques un botón.
          </p>
          {conectar('Reconectar mi Gmail')}
        </div>
      ) : null}
      {casilla.configurado && casilla.estado === 'ACTIVE' && casilla.puedeEtiquetar && !casilla.usaDrive ? (
        <div className="fila">
          <p className="estado estado--aviso">
            Reconectá tu Gmail para adjuntar la póliza al mail de renovación o compartirla en Drive con el cliente. Google te va a
            pedir permiso para Drive; Broker OS sólo baja o comparte la póliza cuando lo elegís al enviar.
          </p>
          {conectar('Reconectar mi Gmail')}
        </div>
      ) : null}
      {casilla.configurado && casilla.estado === 'ACTIVE' && casilla.puedeEtiquetar && casilla.usaDrive && !casilla.usaCalendar ? (
        <div className="fila">
          <p className="meta">
            Si querés agendar tareas y plazos de siniestros en tu Google Calendar, reconectá tu Gmail y aceptá el permiso de
            Calendar. Broker OS sólo agenda cuando lo elegís en la ficha.
          </p>
          {conectar('Reconectar mi Gmail')}
        </div>
      ) : null}
      {!casilla.configurado ? null : casilla.estado === 'ACTIVE' ? (
        <div className="fila">
          <p className="meta">
            Tu Gmail ({casilla.email}) está conectado. Lo que marques con la etiqueta «{ETIQUETA_DE_CORREO}», o guardes desde
            «Mis correos recientes», queda en Broker OS y lo ve todo el equipo.
            {casilla.ultimaSincronizacion === null ? ' Todavía no se sincronizó.' : ` Última revisión: ${instante(casilla.ultimaSincronizacion)}.`}
          </p>
          <Link className="boton boton--chico" href="/correos/recientes">
            Mis correos recientes
          </Link>
          <form action={desconectarGmail}>
            <BotonEnviar className="boton--secundario boton--chico">Desconectar</BotonEnviar>
          </form>
        </div>
      ) : casilla.estado === 'RECONNECT' ? (
        <div className="fila">
          <p className="estado estado--aviso">Google cortó el permiso de tu Gmail, por ejemplo al cambiar la contraseña.</p>
          {conectar('Reconectar mi Gmail')}
        </div>
      ) : (
        <div className="fila">
          <p className="meta">
            Conectá tu Gmail para guardar en Broker OS los correos que marques con la etiqueta «{ETIQUETA_DE_CORREO}». Broker OS
            sólo guarda lo que marcás.
          </p>
          {conectar('Conectar mi Gmail')}
        </div>
      )}
    </section>
  )
}
