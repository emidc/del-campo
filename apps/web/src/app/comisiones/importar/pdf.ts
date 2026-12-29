// El texto de un PDF, leído en el navegador. La librería se descarga recién al elegir un archivo.

export const textoDePdf = async (archivo: File, avance: (pagina: number, total: number) => void): Promise<string> => {
  const pdfjs = await import('pdfjs-dist')
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString()
  const tarea = pdfjs.getDocument({ data: await archivo.arrayBuffer() })
  const documento = await tarea.promise
  const paginas: string[] = []
  try {
    for (let n = 1; n <= documento.numPages; n++) {
      const pagina = await documento.getPage(n)
      const { items } = await pagina.getTextContent()
      paginas.push(items.map((i) => ('str' in i ? `${i.str}${i.hasEOL ? '\n' : ''}` : '')).join(' '))
      pagina.cleanup()
      avance(n, documento.numPages)
    }
  } finally {
    await tarea.destroy()
  }
  return paginas.join('\n')
}
