// Texto libre con sus mails y direcciones web como vínculos: notas de la ficha y comentarios
// de la póliza.

import type { ReactNode } from 'react'

const ENLACE = /(https?:\/\/[^\s<>()]+[^\s<>().,;:!?]|www\.[^\s<>()]+[^\s<>().,;:!?]|[\w.+-]+@[\w-]+(?:\.[\w-]+)+)/g

/** El texto con sus mails y direcciones web como vínculos. */
export const conVinculos = (texto: string): ReactNode[] =>
  texto.split(ENLACE).map((parte, i) => {
    if (i % 2 === 0) return parte
    const href = parte.includes('@') && !parte.includes('/') ? `mailto:${parte}` : parte.startsWith('www.') ? `https://${parte}` : parte
    return (
      <a key={i} href={href} target={href.startsWith('mailto:') ? undefined : '_blank'} rel="noreferrer">
        {parte}
      </a>
    )
  })
