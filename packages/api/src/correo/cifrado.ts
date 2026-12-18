// El permiso de Google de cada casilla se guarda cifrado con AES-256-GCM. La clave vive en
// Vercel (`GMAIL_TOKEN_KEY`), no en la base: una copia de la base sola no alcanza para leer
// el correo de nadie. Formato: iv (12 bytes) · tag (16) · texto cifrado. Las contraseñas de
// los portales de las compañías y los números de los medios de pago usan lo mismo, cada uno
// con su propia clave (`PORTALES_KEY`, `MEDIOS_DE_PAGO_KEY`).

import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

const IV = 12
const TAG = 16

/** La clave en base64, de 32 bytes exactos (`openssl rand -base64 32`). */
export const claveDeTokens = (base64: string, variable = 'GMAIL_TOKEN_KEY'): Buffer => {
  const clave = Buffer.from(base64, 'base64')
  if (clave.length !== 32) throw new Error(`${variable} tiene que ser de 32 bytes en base64 (openssl rand -base64 32)`)
  return clave
}

export const cifrar = (texto: string, clave: Buffer): Buffer => {
  const iv = randomBytes(IV)
  const cifrador = createCipheriv('aes-256-gcm', clave, iv)
  const cuerpo = Buffer.concat([cifrador.update(texto, 'utf8'), cifrador.final()])
  return Buffer.concat([iv, cifrador.getAuthTag(), cuerpo])
}

/** Lanza si la clave no es la que cifró o si los datos se alteraron. */
export const descifrar = (datos: Uint8Array, clave: Buffer): string => {
  const buffer = Buffer.from(datos)
  if (buffer.length <= IV + TAG) throw new Error('permiso cifrado inválido')
  const descifrador = createDecipheriv('aes-256-gcm', clave, buffer.subarray(0, IV))
  descifrador.setAuthTag(buffer.subarray(IV, IV + TAG))
  return Buffer.concat([descifrador.update(buffer.subarray(IV + TAG)), descifrador.final()]).toString('utf8')
}
