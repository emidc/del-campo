// Una llave sin cerrar en una hoja de estilos no rompe el build: el navegador anida todo lo que
// sigue dentro de esa regla y la mitad de la aplicación se queda sin estilos (el Resumen de
// riesgos y el portal, 06/12/2026). Este test lo frena antes del merge.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const hojas = ['apps/web/src/app/globals.css', 'apps/risk/src/app/globals.css']

/** La primera llave que abre y no cierra (o que cierra sin abrir), con su línea; null si están parejas. */
const llaveSuelta = (css) => {
  const abiertas = []
  let linea = 1
  for (let n = 0; n < css.length; n += 1) {
    const c = css[n]
    if (c === '\n') linea += 1
    else if (c === '/' && css[n + 1] === '*') {
      const fin = css.indexOf('*/', n + 2)
      const hasta = fin === -1 ? css.length : fin + 2
      linea += css.slice(n, hasta).split('\n').length - 1
      n = hasta - 1
    } else if (c === '"' || c === "'") {
      const fin = css.indexOf(c, n + 1)
      n = fin === -1 ? css.length : fin
    } else if (c === '{') abiertas.push(linea)
    else if (c === '}' && abiertas.pop() === undefined) return `una llave de cierre de más en la línea ${String(linea)}`
  }
  return abiertas.length === 0 ? null : `la llave de la línea ${String(abiertas.at(-1))} no se cierra`
}

for (const hoja of hojas) {
  test(`${hoja}: cada llave que abre, cierra`, () => {
    const css = readFileSync(fileURLToPath(new URL(`../../${hoja}`, import.meta.url)), 'utf8')
    assert.equal(llaveSuelta(css), null)
  })
}

test('el chequeo encuentra la llave que falta', () => {
  assert.equal(llaveSuelta('.a {\n  color: red;\n\n@media (x) {\n  .b { c: d; }\n}\n'), 'la llave de la línea 1 no se cierra')
  assert.equal(llaveSuelta('/* { */ .a { content: "}"; }'), null)
  assert.equal(llaveSuelta('.a { }\n}'), 'una llave de cierre de más en la línea 2')
})
