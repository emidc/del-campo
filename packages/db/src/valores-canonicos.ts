// Nombres canónicos de productores, riesgos y compañías que Zoho trae escritos de varias
// formas («Jimena» y «Jimena Gonzalez», «TRAILER», «GALICIA»). El importador los pasa por
// acá para que una reimportación no vuelva a abrir los desplegables de Renovaciones y
// Pagos. La migración 0039 corrige con la misma lista lo que ya estaba cargado.

/** Sin mayúsculas, tildes ni espacios de más, para comparar «Josefina Del Campo» con «josefina del campo». */
const clave = (texto: string): string =>
  texto.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase()

const mapa = (grupos: Readonly<Record<string, readonly string[]>>): ReadonlyMap<string, string> =>
  new Map(Object.entries(grupos).flatMap(([canonico, variantes]) => [canonico, ...variantes].map((v) => [clave(v), canonico] as const)))

const PRODUCTORES = mapa({
  'Jimena Gonzalez': ['Jimena'],
  'Josefina del Campo': ['Jose', 'Josefina'],
  'Manuel del Campo': ['Manu', 'Manuel'],
  'Victoria Gonzalez': ['Victoria'],
  'Cristina Dilello': ['Cristina', 'Cristina Di Lello'],
  'Norden Brokers': ['Norden Brokers S.A.', 'Norden Brokers SA'],
})

const RIESGOS = mapa({
  Trailer: [],
  'Responsabilidad civil patronal': ['Resp. Civil Patronal'],
})

const COMPANIAS = mapa({
  // RUS (Río Uruguay) quedó en Zoho por Royal, que hoy es Galicia (Emiliano, 2026-12-11).
  Galicia: ['RUS'],
  // Así figura a veces como estudio liquidador de un siniestro.
  'La Mercantil Andina': ['La Mercantil', 'Mercantil Andina'],
})

const canonico =
  (m: ReadonlyMap<string, string>) =>
  <T extends string | null>(valor: T): T =>
    (valor === null ? valor : (m.get(clave(valor)) ?? valor)) as T

export const productorCanonico = canonico(PRODUCTORES)
export const riesgoCanonico = canonico(RIESGOS)
export const companiaCanonica = canonico(COMPANIAS)
