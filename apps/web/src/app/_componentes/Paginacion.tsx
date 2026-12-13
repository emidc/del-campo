import Link from 'next/link'

/** Los enlaces a las páginas de una lista larga. No muestra nada si hay una sola página. */
export function Paginacion({
  pagina,
  paginas,
  desde,
  hasta,
  total,
  enlace,
}: {
  readonly pagina: number
  readonly paginas: number
  readonly desde: number
  readonly hasta: number
  readonly total: number
  /** La dirección de una página. */
  readonly enlace: (pagina: number) => string
}) {
  if (paginas <= 1) return null
  return (
    <nav className="paginacion" aria-label="Páginas">
      <span className="paginacion__resumen">
        {desde}–{hasta} de {total}
      </span>
      {pagina > 1 ? (
        <Link href={enlace(pagina - 1)} className="paginacion__paso">
          ← Anterior
        </Link>
      ) : null}
      {Array.from({ length: paginas }, (_, i) => i + 1).map((n) => (
        <Link
          key={n}
          href={enlace(n)}
          className={n === pagina ? 'paginacion__numero paginacion__numero--activo' : 'paginacion__numero'}
          aria-current={n === pagina ? 'page' : undefined}
        >
          {n}
        </Link>
      ))}
      {pagina < paginas ? (
        <Link href={enlace(pagina + 1)} className="paginacion__paso">
          Siguiente →
        </Link>
      ) : null}
    </nav>
  )
}
