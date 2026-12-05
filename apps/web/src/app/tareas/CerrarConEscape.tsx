'use client'

// Escape cierra el panel de la tarea, salvo que se esté escribiendo o haya un diálogo abierto.

import { useRouter } from 'next/navigation'
import { useEffect } from 'react'

export function CerrarConEscape({ href }: { readonly href: string }) {
  const router = useRouter()
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      const activo = document.activeElement
      if (activo instanceof HTMLInputElement || activo instanceof HTMLTextAreaElement || activo instanceof HTMLSelectElement) return
      if (document.querySelector('dialog[open]') !== null) return
      router.replace(href, { scroll: false })
    }
    window.addEventListener('keydown', alTeclear)
    return () => {
      window.removeEventListener('keydown', alTeclear)
    }
  }, [href, router])
  return null
}
