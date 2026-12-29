'use client'

// Anotar un contacto: qué pasó, qué se busca y cuándo es el próximo. Si no respondió, sólo pide
// el próximo paso y la fecha.

import { useState } from 'react'

import { BotonEnviar } from '@/app/_componentes/BotonEnviar'

import { contactar } from './acciones'

export interface FechaPropuesta {
  readonly valor: string
  readonly etiqueta: string
}

export function AnotarContacto({
  id,
  canales,
  fechas,
  elegida,
  manana,
  objetivo,
  proximo,
}: {
  readonly id: string
  readonly canales: readonly (readonly [string, string])[]
  readonly fechas: readonly FechaPropuesta[]
  readonly elegida: string
  readonly manana: string
  readonly objetivo: string
  readonly proximo: string
}) {
  const [respondio, setRespondio] = useState(true)
  const [cuando, setCuando] = useState(elegida)
  return (
    <form action={contactar} className="contacto">
      <input type="hidden" name="id" value={id} />
      <fieldset className="opciones">
        <legend>Cómo fue</legend>
        {canales.map(([valor, etiqueta], i) => (
          <label key={valor}>
            <input type="radio" name="canal" value={valor} defaultChecked={i === 0} required />
            {etiqueta}
          </label>
        ))}
      </fieldset>
      <fieldset className="opciones">
        <legend>Resultado</legend>
        {[true, false].map((si) => (
          <label key={String(si)}>
            <input
              type="radio"
              name="respondio"
              value={si ? '1' : '0'}
              checked={respondio === si}
              onChange={() => {
                setRespondio(si)
              }}
            />
            {si ? 'Respondió' : 'No respondió'}
          </label>
        ))}
      </fieldset>
      {respondio ? (
        <>
          <label>
            Qué pasó
            <textarea name="que" rows={2} maxLength={1000} required placeholder="Lo que dijo o acordaron" />
          </label>
          <label>
            Qué querés lograr
            <input name="objetivo" maxLength={200} required defaultValue={objetivo} placeholder="Por ejemplo: una reunión con quien decide" />
          </label>
        </>
      ) : null}
      <label>
        Próximo paso
        <input name="proximo" maxLength={200} required defaultValue={proximo} placeholder="Lo que vas a hacer vos" />
      </label>
      <fieldset className="opciones">
        <legend>Cuándo</legend>
        {[...fechas, { valor: 'otra', etiqueta: 'Otra fecha' }].map((f) => (
          <label key={f.valor}>
            <input
              type="radio"
              name="cuando"
              value={f.valor}
              checked={cuando === f.valor}
              onChange={() => {
                setCuando(f.valor)
              }}
            />
            {f.etiqueta}
          </label>
        ))}
        {cuando === 'otra' ? <input type="date" name="fecha" min={manana} required aria-label="Fecha del próximo contacto" /> : null}
      </fieldset>
      <BotonEnviar className="boton--chico">Guardar contacto</BotonEnviar>
    </form>
  )
}
