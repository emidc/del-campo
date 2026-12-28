'use client'

// El alta en una línea de la lista de tareas: escribir y Enter. El formulario completo, con
// cliente, responsable y lo demás, sigue en «Nueva tarea».

import { useRef, useState, useTransition } from 'react'

import { IconoCalendario } from '@/app/_componentes/Iconos'
import { crearRapida } from '@/app/tareas/acciones'

import { useAvisos } from './AvisosDeTareas'
import type { Atajo } from './senales'

export function AltaRapida({ atajos, abrir }: { readonly atajos: readonly Atajo[]; /** La lista con el parámetro `tarea` por completar. */ readonly abrir: string }) {
  const { avisar } = useAvisos()
  const [titulo, setTitulo] = useState('')
  const [vence, setVence] = useState(atajos[0]?.fecha ?? '')
  const [agendar, setAgendar] = useState(false)
  const [enviando, iniciar] = useTransition()
  const campo = useRef<HTMLInputElement>(null)

  return (
    <form
      className="linea-alta"
      onSubmit={(e) => {
        e.preventDefault()
        if (enviando || titulo.trim() === '') return
        iniciar(async () => {
          const r = await crearRapida({ titulo, vence, agendar })
          if (r.ok) {
            setTitulo('')
            setAgendar(false)
            avisar({ texto: r.aviso, abrir: `${abrir}${r.id}` })
          } else avisar({ texto: r.error, error: true })
          campo.current?.focus()
        })
      }}
    >
      <input
        ref={campo}
        value={titulo}
        maxLength={200}
        required
        aria-label="Tarea nueva"
        placeholder="Agregar una tarea: escribí y Enter"
        onChange={(e) => {
          setTitulo(e.target.value)
        }}
      />
      <select
        className="pastilla"
        aria-label="Vence"
        value={vence}
        onChange={(e) => {
          setVence(e.target.value)
        }}
      >
        {atajos.map((a, n) => (
          <option key={a.etiqueta} value={a.fecha}>
            {n === 0 ? 'Vence hoy' : a.etiqueta === 'Lunes' ? 'El lunes' : a.etiqueta}
          </option>
        ))}
        <option value="">Sin fecha</option>
      </select>
      <label className="linea-alta__calendar">
        <input
          type="checkbox"
          checked={agendar && vence !== ''}
          disabled={vence === ''}
          onChange={(e) => {
            setAgendar(e.target.checked)
          }}
        />
        <IconoCalendario />
        Calendar
      </label>
      <button type="submit" className="boton boton--chico" disabled={enviando}>
        Agregar
      </button>
    </form>
  )
}
