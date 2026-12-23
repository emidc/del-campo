// Los documentos de la póliza y de sus endosos en una sola lista, sin repetir archivos.

import type { PolicyDocument } from '@del-campo/api'

const TIPOS: Readonly<Record<PolicyDocument['type'], string>> = {
  POLIZA: 'Póliza',
  ENDOSO: 'Endoso',
  CERTIFICADO: 'Certificado',
  CARPETA: 'Carpeta',
}

/** «Póliza», «Endoso 3» o, si es el mismo archivo, «Póliza · Endoso 3». */
const nombre = (d: PolicyDocument): string => {
  const endosos = d.sources.filter((s) => s.source === 'ENDORSEMENT').map((s) => (s.endorsementNumber === null ? 'Endoso' : `Endoso ${s.endorsementNumber}`))
  return (d.type === 'ENDOSO' ? endosos : [TIPOS[d.type], ...endosos]).join(' · ')
}

export function Documentos({ documentos }: { readonly documentos: readonly PolicyDocument[] }) {
  return (
    <section className="tarjeta" id="documentos">
      <h2>Documentos</h2>
      <ul className="lista">
        {documentos.map((d) => (
          <li key={d.driveFileId}>
            {d.driveUrl === null ? (
              nombre(d)
            ) : (
              <a href={d.driveUrl} target="_blank" rel="noreferrer">
                {nombre(d)}
              </a>
            )}
            {d.unverified ? <span className="meta"> según Zoho</span> : null}
          </li>
        ))}
      </ul>
    </section>
  )
}
