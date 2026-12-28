// Íconos de trazo, sin biblioteca. Heredan el color del texto y no se anuncian: el botón
// que los lleva tiene su propio nombre accesible.

import type { ReactNode } from 'react'

const Trazo = ({ children }: { readonly children: ReactNode }) => (
  <svg
    className="icono"
    viewBox="0 0 24 24"
    width="16"
    height="16"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    {children}
  </svg>
)

export const IconoLapiz = () => (
  <Trazo>
    <path d="M12 20h9" />
    <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
  </Trazo>
)

export const IconoMas = () => (
  <Trazo>
    <path d="M12 5v14M5 12h14" />
  </Trazo>
)

export const IconoCruz = () => (
  <Trazo>
    <path d="M18 6 6 18M6 6l12 12" />
  </Trazo>
)

/** Un círculo tachado: la póliza no sigue (Anulada o No se renueva). */
export const IconoNoSigue = () => (
  <Trazo>
    <circle cx="12" cy="12" r="9" />
    <path d="m5.7 5.7 12.6 12.6" />
  </Trazo>
)

/** Una tilde en un círculo: todas las cuotas que quedaban, pagadas. */
export const IconoPagadaCompleta = () => (
  <Trazo>
    <circle cx="12" cy="12" r="9" />
    <path d="m8 12.5 2.5 2.5L16 9.5" />
  </Trazo>
)

export const IconoCheck = () => (
  <Trazo>
    <path d="M20 6 9 17l-5-5" />
  </Trazo>
)

export const IconoPapelera = () => (
  <Trazo>
    <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" />
  </Trazo>
)

/** Crear gestión: una carpeta. */
export const IconoGestion = () => (
  <Trazo>
    <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
    <path d="M12 11v5M9.5 13.5h5" />
  </Trazo>
)

/** Tarea de seguimiento: un reloj. */
export const IconoTarea = () => (
  <Trazo>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </Trazo>
)

/** Renovar póliza: dos flechas en círculo. */
export const IconoRenovar = () => (
  <Trazo>
    <path d="M21 12a9 9 0 0 1-15.5 6.2L3 16" />
    <path d="M3 12A9 9 0 0 1 18.5 5.8L21 8" />
    <path d="M21 3v5h-5M3 21v-5h5" />
  </Trazo>
)

/** Registrar refacturación: un comprobante. */
export const IconoRefacturar = () => (
  <Trazo>
    <path d="M6 2h12v20l-3-2-3 2-3-2-3 2Z" />
    <path d="M9 7h6M9 11h6M9 15h4" />
  </Trazo>
)

/** Enviar o enviado por WhatsApp: un globo de diálogo con un teléfono, de trazo y sin el logo verde. */
export const IconoWhatsapp = () => (
  <Trazo>
    <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />
    <path d="M9.5 8.5c0 3.3 2.7 6 6 6l1-1.5-2-1-1 .7a3.5 3.5 0 0 1-2.2-2.2l.7-1-1-2Z" strokeWidth="1.5" />
  </Trazo>
)

/** Enviar o enviado por mail: un sobre. */
export const IconoCorreo = () => (
  <Trazo>
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <path d="m3 7 9 6 9-6" />
  </Trazo>
)

/** Llamar por teléfono: un tubo. */
export const IconoTelefono = () => (
  <Trazo>
    <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2Z" />
  </Trazo>
)

/** Esperando a alguien: un reloj. */
export const IconoReloj = () => (
  <Trazo>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </Trazo>
)

/** Las partes de una tarea: una lista con tildes. */
export const IconoLista = () => (
  <Trazo>
    <path d="M4 7l1.5 1.5L8 6M4 16l1.5 1.5L8 15M12 7.5h8M12 16.5h8" />
  </Trazo>
)

/** Google Calendar: una hoja de almanaque. */
export const IconoCalendario = () => (
  <Trazo>
    <rect x="3.5" y="5" width="17" height="15.5" rx="3" />
    <path d="M3.5 10h17M8 3v4M16 3v4" />
  </Trazo>
)

/** Copiar al portapapeles: dos hojas. */
export const IconoCopiar = () => (
  <Trazo>
    <rect x="9" y="9" width="12" height="12" rx="2" />
    <path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" />
  </Trazo>
)
