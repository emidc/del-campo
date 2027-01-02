import type { NextConfig } from 'next'

const config: NextConfig = {
  // Los paquetes del workspace se publican como TypeScript sin compilar (`exports`
  // apunta a `./src/index.ts`), así que el build de la app los transpila.
  transpilePackages: ['@del-campo/api', '@del-campo/db'],

  // `postgres` usa sockets de Node: no puede pasar por el bundler ni correr en el edge
  // runtime. Dejarlo externo es también la garantía de que la base sólo se toca del lado
  // del servidor.
  serverExternalPackages: ['postgres'],

  // El mail de un siniestro sube sus adjuntos por una server action (el tope de Next es 1 MB
  // y el de Vercel, 4,5 MB).
  experimental: { serverActions: { bodySizeLimit: '4.5mb' } },

  // El build sí falla ante un error de tipos. El lint autoritativo, en cambio, es
  // `pnpm lint` en la raíz, que es donde viven los límites de módulo de R-25; Next 16 ya
  // no corre ESLint durante el build, así que no hay una segunda opinión que conciliar.
  typescript: { ignoreBuildErrors: false },

  // Descubrimiento OAuth del servidor MCP (lo usa Gemini). Cada agente lo busca en la raíz
  // o con la ruta del recurso detrás, así que las dos formas van al mismo handler.
  rewrites: () =>
    Promise.resolve([
      // La dirección de sólo lectura es otro recurso. Va primero: gana la primera que coincide.
      { source: '/.well-known/oauth-protected-resource/api/mcp/lectura', destination: '/api/oauth/metadatos/recurso-lectura' },
      { source: '/.well-known/oauth-protected-resource/:ruta*', destination: '/api/oauth/metadatos/recurso' },
      { source: '/.well-known/oauth-authorization-server/:ruta*', destination: '/api/oauth/metadatos/servidor' },
      { source: '/.well-known/openid-configuration/:ruta*', destination: '/api/oauth/metadatos/servidor' },
    ]),
}

export default config
