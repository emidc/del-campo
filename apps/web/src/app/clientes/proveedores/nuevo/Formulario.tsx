'use client'

// El formulario de «Nuevo proveedor»: categoría y nombre; el teléfono y el mail son opcionales.

import { useActionState } from 'react'

import { BotonEnviar } from '@/app/_componentes/BotonEnviar'

import { crear } from '../acciones'

export function FormularioDeProveedor({
  categorias,
  categoria,
}: {
  readonly categorias: readonly { readonly valor: string; readonly etiqueta: string }[]
  readonly categoria: string
}) {
  const [estado, enviar] = useActionState(crear, null)
  return (
    <form action={enviar} className="buscador">
      <div className="campo">
        <label htmlFor="categoria">Categoría</label>
        <select id="categoria" name="categoria" required defaultValue={categoria}>
          <option value="" disabled>
            Elegir…
          </option>
          {categorias.map((c) => (
            <option key={c.valor} value={c.valor}>
              {c.etiqueta}
            </option>
          ))}
        </select>
      </div>
      <div className="campo" style={{ gridColumn: 'span 2' }}>
        <label htmlFor="nombre">Nombre</label>
        <input id="nombre" name="nombre" required maxLength={160} placeholder="Por ejemplo: Estudio Liquidador Sur" />
      </div>
      <div className="campo">
        <label htmlFor="telefono">Teléfono (opcional)</label>
        <input id="telefono" name="telefono" type="tel" maxLength={120} placeholder="261 555 0101" />
      </div>
      <div className="campo">
        <label htmlFor="mail">Mail (opcional)</label>
        <input id="mail" name="mail" type="email" maxLength={120} />
      </div>
      {estado?.ok === false ? (
        <p className="estado estado--aviso" role="alert" style={{ gridColumn: '1 / -1' }}>
          {estado.error}
        </p>
      ) : null}
      <div className="acciones">
        <BotonEnviar>Guardar proveedor</BotonEnviar>
      </div>
    </form>
  )
}
