import {
  CATEGORIAS_DE_PROVEEDOR,
  PROVIDER_CATEGORIES,
  TOPE_DE_CLIENTES,
  TOPE_DE_PROSPECTOS,
  TOPE_DE_PROVEEDORES,
  clientes,
  isProviderCategory,
  latestBatch,
  proveedores,
  prospectos,
} from '@del-campo/api'
import Link from 'next/link'

import { Cabecera } from '@/app/_componentes/Cabecera'
import { fecha } from '@/lib/formato'
import { consultar, requireAdmitted } from '@/lib/sesion'

export const dynamic = 'force-dynamic'

const uno = (valor: string | string[] | undefined): string | undefined => (Array.isArray(valor) ? valor[0] : valor)

/**
 * Clientes: empresas y personas en una lista, con un solo cuadro para filtrar, como en el
 * prototipo. La tercera pestaña son los prospectos pendientes, de los dos tipos; la cuarta,
 * los proveedores (compañías, estudios, talleres y otros).
 */
export default async function ClientesPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const principal = await requireAdmitted()
  const parametros = await searchParams
  const tipo = uno(parametros.tipo)
  const texto = (uno(parametros.q) ?? '').trim().slice(0, 100)
  const pedida = uno(parametros.categoria)
  const categoria = isProviderCategory(pedida) ? pedida : null
  const [lote, empresas, gente, pendientes, deProveedores] = await consultar(
    Promise.all([
      latestBatch(principal),
      clientes(principal, 'ORGANIZATION', texto),
      clientes(principal, 'PERSON', texto),
      prospectos(principal, texto),
      proveedores(principal, texto, tipo === 'proveedores' ? categoria : null),
    ]),
  )
  const enProveedores = tipo === 'proveedores'
  const enProspectos = tipo === 'prospectos'
  // Desde el buscador de la barra no se elige pestaña: se abre la que tenga resultados.
  const personas = tipo === 'personas' || (tipo === undefined && empresas.total === 0 && gente.total > 0)
  const lista = personas ? gente : empresas
  const pestana = enProveedores ? 'proveedores' : enProspectos ? 'prospectos' : personas ? 'personas' : 'empresas'
  const hacia = (tipo: 'empresas' | 'personas' | 'prospectos' | 'proveedores') =>
    `/clientes?${new URLSearchParams({ tipo, ...(texto === '' ? {} : { q: texto }) }).toString()}`

  return (
    <main className="envoltorio">
      <Cabecera lote={lote} email={principal.email} />

      <p className="antetitulo">Clientes</p>
      <div className="encabezado">
        <h1>{enProveedores ? 'Proveedores' : enProspectos ? 'Prospectos' : personas ? 'Personas' : 'Empresas'}</h1>
        {enProveedores ? (
          <Link className="boton" href={`/clientes/proveedores/nuevo${categoria === null || categoria === 'COMPANIA' ? '' : `?categoria=${categoria}`}`}>
            Nuevo proveedor
          </Link>
        ) : (
          <Link className="boton" href="/clientes/prospectos/nuevo">
            Nuevo prospecto
          </Link>
        )}
      </div>
      {uno(parametros.eliminado) === '1' ? (
        <p className="estado" role="status">
          El contacto se eliminó definitivamente.
        </p>
      ) : null}

      <nav className="pestanas" aria-label="Tipo de cliente">
        <Link href={hacia('empresas')} aria-current={pestana === 'empresas' ? 'page' : undefined}>
          Empresas ({empresas.total})
        </Link>
        <Link href={hacia('personas')} aria-current={pestana === 'personas' ? 'page' : undefined}>
          Personas ({gente.total})
        </Link>
        <Link href={hacia('prospectos')} aria-current={pestana === 'prospectos' ? 'page' : undefined}>
          Prospectos ({pendientes.total})
        </Link>
        <Link href={hacia('proveedores')} aria-current={pestana === 'proveedores' ? 'page' : undefined}>
          Proveedores ({deProveedores.total})
        </Link>
      </nav>

      <form className="filtro" method="get" action="/clientes" role="search">
        <input type="hidden" name="tipo" value={pestana} />
        {enProveedores ? (
          <>
            <label className="sr" htmlFor="categoria">
              Categoría
            </label>
            <select id="categoria" name="categoria" defaultValue={categoria ?? ''}>
              <option value="">Todas las categorías</option>
              {PROVIDER_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {CATEGORIAS_DE_PROVEEDOR[c]}
                </option>
              ))}
            </select>
          </>
        ) : null}
        <label className="sr" htmlFor="q">
          Filtrar clientes
        </label>
        <input
          id="q"
          name="q"
          type="search"
          defaultValue={texto}
          placeholder={
            enProveedores ? 'Filtrar por nombre' : enProspectos ? 'Filtrar por nombre, DNI o CUIT' : personas ? 'Filtrar por nombre o DNI' : 'Filtrar por nombre o CUIT'
          }
          autoComplete="off"
        />
        <button type="submit">Filtrar</button>
        {texto === '' && categoria === null ? null : (
          <Link className="boton boton--secundario" href={`/clientes?tipo=${pestana}`}>
            Limpiar
          </Link>
        )}
      </form>

      {enProveedores ? (
        deProveedores.providers.length === 0 ? (
          <p className="estado">{texto === '' && categoria === null ? 'No hay proveedores cargados.' : 'Ningún proveedor coincide con el filtro.'}</p>
        ) : (
          <>
            <div className="desborde">
              <table>
                <thead>
                  <tr>
                    <th>Proveedor</th>
                    <th>Categoría</th>
                    <th>Teléfono</th>
                    <th>Mail</th>
                  </tr>
                </thead>
                <tbody>
                  {deProveedores.providers.map((p) => (
                    <tr key={p.partyId}>
                      <td>
                        <Link className="nombre" href={`/parte/${p.partyId}`}>
                          {p.name}
                        </Link>
                      </td>
                      <td>{CATEGORIAS_DE_PROVEEDOR[p.category]}</td>
                      <td>
                        {p.phones[0] === undefined ? '—' : <a href={`tel:${p.phones[0].replace(/[^\d+]/g, '')}`}>{p.phones[0]}</a>}
                      </td>
                      <td>{p.emails[0] === undefined ? '—' : <a href={`mailto:${p.emails[0]}`}>{p.emails[0]}</a>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="conteos">
              {deProveedores.total > deProveedores.providers.length
                ? `Se muestran ${String(deProveedores.providers.length)} de ${String(deProveedores.total)}. Filtrá para acotar: la lista trae hasta ${String(TOPE_DE_PROVEEDORES)}.`
                : `${String(deProveedores.total)} ${deProveedores.total === 1 ? 'proveedor' : 'proveedores'}.`}
            </p>
          </>
        )
      ) : enProspectos ? (
        pendientes.prospects.length === 0 ? (
          <p className="estado">
            {texto === '' ? 'No hay prospectos pendientes.' : `Ningún prospecto coincide con «${texto}».`}
          </p>
        ) : (
          <>
            <div className="desborde">
              <table>
                <thead>
                  <tr>
                    <th>Nombre</th>
                    <th>Descripción</th>
                    <th>DNI o CUIT</th>
                    <th>Calificación</th>
                    <th>Cargado</th>
                  </tr>
                </thead>
                <tbody>
                  {pendientes.prospects.map((p) => (
                    <tr key={p.partyId}>
                      <td>
                        <Link className="nombre" href={`/parte/${p.partyId}`}>
                          {p.displayName}
                        </Link>
                      </td>
                      <td>{p.description ?? '—'}</td>
                      <td>{p.identifier ?? '—'}</td>
                      <td>{p.rating ?? '—'}</td>
                      <td>{fecha(p.since)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="conteos">
              {pendientes.total > pendientes.prospects.length
                ? `Se muestran ${String(pendientes.prospects.length)} de ${String(pendientes.total)}. Filtrá para acotar: la lista trae hasta ${String(TOPE_DE_PROSPECTOS)}.`
                : `${String(pendientes.total)} ${pendientes.total === 1 ? 'prospecto' : 'prospectos'}.`}
            </p>
          </>
        )
      ) : lista.clients.length === 0 ? (
        <p className="estado">
          {texto === ''
            ? `No hay ${personas ? 'personas' : 'empresas'} cargadas.`
            : `Ninguna ${personas ? 'persona' : 'empresa'} coincide con «${texto}».`}
        </p>
      ) : (
        <>
          <div className="desborde">
            <table>
              <thead>
                <tr>
                  <th>{personas ? 'Nombre' : 'Empresa'}</th>
                  <th>Descripción</th>
                  <th>{personas ? 'DNI' : 'CUIT'}</th>
                  <th>Calificación</th>
                  <th>Pólizas vigentes</th>
                </tr>
              </thead>
              <tbody>
                {lista.clients.map((c) => (
                  <tr key={c.partyId}>
                    <td>
                      <Link className="nombre" href={`/parte/${c.partyId}`}>
                        {c.displayName}
                      </Link>
                    </td>
                    <td>{c.description ?? '—'}</td>
                    <td>{(personas ? c.dni : c.cuit) ?? '—'}</td>
                    <td>{c.rating ?? '—'}</td>
                    <td>{c.policies}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="conteos">
            {lista.total > lista.clients.length
              ? `Se muestran ${String(lista.clients.length)} de ${String(lista.total)}. Filtrá para acotar: la lista trae hasta ${String(TOPE_DE_CLIENTES)}.`
              : `${String(lista.total)} ${personas ? (lista.total === 1 ? 'persona' : 'personas') : lista.total === 1 ? 'empresa' : 'empresas'}.`}
          </p>
        </>
      )}
    </main>
  )
}
