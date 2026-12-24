'use client'

// «+ Sumar interlocutor»: el rol elegido acota la lista de la base. Para una compañía se ven
// sólo compañías; para un liquidador, los estudios liquidadores; y así. «Mostrar toda la
// base» vuelve a la lista completa. Para un gestor se elige entre los gestores de la compañía
// del siniestro, cargados en su ficha: su nombre, teléfono y mail completan el formulario.

import type { ClaimContactRole, ProviderCategory } from '@del-campo/api'
import Link from 'next/link'
import { useState } from 'react'

import { BotonEnviar } from '@/app/_componentes/BotonEnviar'
import { Desplegable, type OpcionDesplegable } from '@/app/_componentes/Desplegable'

import { sumarAlSiniestro } from './acciones'

export interface Candidato {
  readonly partyId: string
  readonly name: string
  /** `null`: el cliente o uno de sus contactos. */
  readonly category: ProviderCategory | null
}

/** Un gestor de la compañía del siniestro, de la ficha de la compañía. */
export interface GestorDeLaCompania {
  readonly id: string
  readonly nombre: string
  readonly telefono: string | null
  readonly mail: string | null
}

/** Lo que va en «Otro teléfono o correo»: el envío del próximo paso toma el mail de acá. */
const contactoDe = (g: GestorDeLaCompania): string => [g.telefono, g.mail].filter((d) => d !== null).join(' · ')

/** Qué parte de la base corresponde a cada rol. Sin entrada: toda la base. */
const DE_CADA_ROL: Partial<Record<ClaimContactRole, readonly (ProviderCategory | null)[]>> = {
  CLIENTE: [null],
  COMPANIA: ['COMPANIA'],
  LIQUIDADOR: ['LIQUIDADOR'],
  TALLER: ['TALLER'],
  ABOGADO: ['ABOGADOS'],
  PERITO: ['ESTUDIO_DE_RIESGO', 'LIQUIDADOR'],
}

export function SumarInterlocutor({
  siniestro,
  roles,
  candidatos,
  grupos,
  integrantes,
  compania,
  gestores,
}: {
  readonly siniestro: string
  readonly roles: readonly { readonly valor: ClaimContactRole; readonly etiqueta: string }[]
  readonly candidatos: readonly Candidato[]
  /** El título de cada grupo de la lista: «Del cliente» y el nombre de cada categoría. */
  readonly grupos: Readonly<Record<ProviderCategory | 'CLIENTE', string>>
  readonly integrantes: readonly OpcionDesplegable[]
  /** La compañía del siniestro, con su ficha; `null` sin compañía cargada. */
  readonly compania: { readonly partyId: string; readonly nombre: string } | null
  readonly gestores: readonly GestorDeLaCompania[]
}) {
  const [rol, setRol] = useState<ClaimContactRole>('LIQUIDADOR')
  const [todos, setTodos] = useState(false)
  const [parte, setParte] = useState('')
  const [gestor, setGestor] = useState('')
  const [nombre, setNombre] = useState('')
  const [contacto, setContacto] = useState('')
  const esGestor = rol === 'GESTOR'
  const acotado = DE_CADA_ROL[rol]
  const lista = acotado === undefined || todos ? candidatos : candidatos.filter((c) => acotado.includes(c.category))
  const opciones: OpcionDesplegable[] = lista.map((c) => ({
    valor: c.partyId,
    etiqueta: c.name,
    grupo: grupos[c.category ?? 'CLIENTE'],
  }))
  const etiquetaDelRol = roles.find((r) => r.valor === rol)?.etiqueta.toLowerCase() ?? 'interlocutor'

  return (
    <form action={sumarAlSiniestro} className="formulario-lateral">
      <input type="hidden" name="id" value={siniestro} />
      <div className="formulario-lateral__campo">
        <label htmlFor="i-rol">Rol</label>
        <Desplegable
          id="i-rol"
          name="rol"
          etiqueta="Rol"
          valor={rol}
          opciones={roles}
          onCambio={(nuevo) => {
            setRol(nuevo as ClaimContactRole)
            setParte('')
            setGestor('')
          }}
        />
      </div>
      {esGestor && compania !== null ? (
        <div className="formulario-lateral__campo">
          <label htmlFor="i-gestor">Gestor de {compania.nombre}</label>
          {gestores.length === 0 ? (
            <p className="meta">
              La compañía no tiene gestores cargados. Escribí el nombre abajo o{' '}
              <Link href={`/parte/${compania.partyId}#gestores`}>cargalos en su ficha</Link>.
            </p>
          ) : (
            <>
              <Desplegable
                id="i-gestor"
                name="gestor"
                etiqueta={`Gestor de ${compania.nombre}`}
                valor={gestor}
                vacio="Otro: escribo el nombre"
                opciones={gestores.map((g) => ({ valor: g.id, etiqueta: g.nombre }))}
                onCambio={(elegido) => {
                  setGestor(elegido)
                  setParte('')
                  const g = gestores.find((x) => x.id === elegido)
                  setNombre(g?.nombre ?? '')
                  setContacto(g === undefined ? '' : contactoDe(g))
                }}
              />
              <p className="meta">
                ¿Falta alguno? <Link href={`/parte/${compania.partyId}#gestores`}>Sumalo en la ficha de la compañía</Link>.
              </p>
            </>
          )}
        </div>
      ) : null}
      {esGestor && gestor !== '' ? null : (
        <div className="formulario-lateral__campo">
          <label htmlFor="i-parte">De la base</label>
          <Desplegable
            key={`${rol}-${String(todos)}`}
            id="i-parte"
            name="parte"
            etiqueta="De la base"
            valor={parte}
            vacio="Nadie de la base: escribo el nombre"
            opciones={opciones}
            onCambio={setParte}
          />
          {acotado === undefined ? null : (
            <label className="formulario-lateral__casilla">
              <input
                type="checkbox"
                checked={todos}
                onChange={(e) => {
                  setTodos(e.target.checked)
                  setParte('')
                }}
              />
              Mostrar toda la base
            </label>
          )}
          {lista.length === 0 && !todos ? (
            <p className="meta">No hay ningún {etiquetaDelRol} en la base. Escribí el nombre o mostrá toda la base.</p>
          ) : null}
        </div>
      )}
      <div className="formulario-lateral__campo">
        <label htmlFor="i-nombre">{parte === '' ? 'Nombre' : 'Persona (opcional)'}</label>
        <input
          id="i-nombre"
          name="nombre"
          maxLength={200}
          required={parte === ''}
          value={nombre}
          onChange={(e) => { setNombre(e.target.value) }}
          placeholder={parte === '' ? 'Nombre y apellido o razón social' : 'Con quién se habla, por ejemplo: Martín (liquidador)'}
        />
      </div>
      <div className="formulario-lateral__campo">
        <label htmlFor="i-contacto">{esGestor && gestor !== '' ? 'Teléfono y mail' : 'Otro teléfono o correo'}</label>
        <input
          id="i-contacto"
          name="contacto"
          maxLength={200}
          placeholder="261 555-1234 o nombre@correo.com"
          value={contacto}
          onChange={(e) => { setContacto(e.target.value) }}
        />
      </div>
      <div className="formulario-lateral__campo">
        <label htmlFor="i-pendiente">Pendiente</label>
        <input id="i-pendiente" name="pendiente" maxLength={300} placeholder="Por ejemplo: mandar el presupuesto" />
      </div>
      <div className="formulario-lateral__campo">
        <label htmlFor="i-responsable">Lo atiende</label>
        <Desplegable id="i-responsable" name="responsable" etiqueta="Lo atiende" vacio="Nadie" opciones={integrantes} />
      </div>
      <p className="meta">
        ¿Un estudio o taller que no está? <Link href="/clientes/proveedores/nuevo">Cargalo como proveedor</Link>.
      </p>
      <BotonEnviar className="boton--chico">Sumar</BotonEnviar>
    </form>
  )
}
