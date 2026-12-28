// Foto en miniatura de un integrante del equipo, o sus iniciales si no tiene foto.

export const fotoDe = (usuario: string): string => `/api/equipo/foto/${usuario}`

const iniciales = (nombre: string): string =>
  nombre
    .replace(/@.*$/, '')
    .split(/[\s._-]+/)
    .filter((p) => p !== '')
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('')

const TONOS = 7

/** Un color fijo por integrante, para distinguir de un vistazo a quienes no tienen foto. */
const tonoDe = (usuario: string): number => Array.from(usuario).reduce((suma, letra) => (suma * 31 + letra.charCodeAt(0)) % 9973, 7) % TONOS

export function Retrato({
  usuario,
  nombre,
  conFoto,
  tamano = 28,
}: {
  readonly usuario: string
  readonly nombre: string
  readonly conFoto: boolean
  readonly tamano?: number
}) {
  const estilo = { width: tamano, height: tamano, fontSize: Math.round(tamano * 0.4) }
  return conFoto ? (
    <img className="retrato" src={fotoDe(usuario)} alt="" width={tamano} height={tamano} style={estilo} />
  ) : (
    <span className="retrato retrato--iniciales" aria-hidden="true" data-tono={tonoDe(usuario)} style={estilo}>
      {iniciales(nombre)}
    </span>
  )
}

/** El nombre de cada integrante como etiqueta; si dos comparten nombre, se agrega el correo. */
export const etiquetasDeIntegrantes = <T extends { readonly name: string; readonly email: string }>(
  integrantes: readonly T[],
): Map<T, string> => {
  const repetidos = new Set(
    integrantes.map((i) => i.name).filter((nombre, indice, todos) => todos.indexOf(nombre) !== indice),
  )
  return new Map(integrantes.map((i) => [i, repetidos.has(i.name) && i.name !== i.email ? `${i.name} (${i.email})` : i.name]))
}

/** Foto y nombre de un integrante en una lista; sin integrante, el texto de reemplazo. */
export function PersonaEnLista({
  integrante,
  reemplazo,
}: {
  readonly integrante: { readonly userId: string; readonly name: string; readonly hasPhoto: boolean } | undefined
  readonly reemplazo: string
}) {
  return integrante === undefined ? (
    <>{reemplazo}</>
  ) : (
    <span className="persona persona--lista">
      <Retrato usuario={integrante.userId} nombre={integrante.name} conFoto={integrante.hasPhoto} tamano={24} />
      <span>{integrante.name}</span>
    </span>
  )
}
