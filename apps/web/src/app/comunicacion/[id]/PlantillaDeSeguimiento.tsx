'use client'

// Con la ventana de 24 h cerrada no se puede mandar texto libre: para retomar la conversación
// se envía la plantilla de seguimiento aprobada por Meta. Quien envía completa el saludo y el
// motivo, y ve el mensaje como le va a llegar al cliente. Cuando responde, se abre la ventana.

import type { Seguimiento } from '@del-campo/api'
import { useState } from 'react'

import { BotonEnviar } from '@/app/_componentes/BotonEnviar'
import { enviarSeguimiento } from '@/app/comunicacion/acciones'

// El mismo tope que valida el servidor (`comunicacion/domain/plantillas.ts`).
const MAX_VARIABLE = 200

export function PlantillaDeSeguimiento({ conversacion, clave, seguimiento }: { readonly conversacion: number; readonly clave: string; readonly seguimiento: Seguimiento }) {
  const [saludo, setSaludo] = useState(seguimiento.saludo)
  const [quien, setQuien] = useState(seguimiento.quienEnvia)
  const [motivo, setMotivo] = useState('')
  const valor = (n: number): string => ([saludo, quien, motivo][n - 1] ?? '').trim() || '…'

  return (
    <form action={enviarSeguimiento} className="buscador">
      <input type="hidden" name="id" value={conversacion} />
      <input type="hidden" name="clave" value={clave} />
      <div className="campo">
        <label htmlFor="saludo">Saludo</label>
        <input id="saludo" name="saludo" value={saludo} onChange={(e) => { setSaludo(e.target.value); }} maxLength={MAX_VARIABLE} required />
      </div>
      {seguimiento.quienEnvia === '' ? (
        <div className="campo">
          <label htmlFor="quien">Tu nombre</label>
          <input id="quien" name="quien" value={quien} onChange={(e) => { setQuien(e.target.value); }} maxLength={MAX_VARIABLE} required />
        </div>
      ) : null}
      <div className="campo" style={{ gridColumn: '1 / -1' }}>
        <label htmlFor="motivo">Motivo</label>
        <input
          id="motivo"
          name="motivo"
          value={motivo}
          onChange={(e) => { setMotivo(e.target.value); }}
          placeholder="la renovación de tu póliza de auto"
          maxLength={MAX_VARIABLE}
          required
        />
        <p className="meta">Completa la frase «la gestión que solicitaste sobre…». Tiene que ser un trámite concreto.</p>
      </div>
      <div className="campo" style={{ gridColumn: '1 / -1' }}>
        <span>Vista previa (el texto aprobado por Meta)</span>
        <p className="vista-de-whatsapp">
          {seguimiento.partes.map((p, i) => (typeof p === 'number' ? <strong key={i}>{valor(p)}</strong> : <span key={i}>{p}</span>))}
        </p>
      </div>
      <div className="acciones">
        <BotonEnviar>Enviar plantilla de seguimiento</BotonEnviar>
      </div>
    </form>
  )
}
