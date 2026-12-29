// El enlace a la carpeta de Drive en los «Datos» de una gestión. La carpeta vive en Drive.

import { CampoEditable } from '@/app/_componentes/Edicion'

import { editarCarpeta } from './acciones'

export function CarpetaDeDrive({ gestion, url }: { readonly gestion: string; readonly url: string | null }) {
  return (
    <CampoEditable etiqueta="Carpeta" tipo="url" valor={url ?? ''} accion={editarCarpeta} ocultos={{ id: gestion }}>
      {url === null ? (
        <span className="sin-cargar">Sin cargar</span>
      ) : (
        <a href={url} target="_blank" rel="noreferrer">
          Abrir en Drive
        </a>
      )}
    </CampoEditable>
  )
}
