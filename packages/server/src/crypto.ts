import { createCipheriv, createDecipheriv, createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { Transform, type TransformCallback } from 'node:stream'
import { env } from './env'

/**
 * Envelope encryption. Every book has its own 256-bit key, stored only after
 * being wrapped by MASTER_KEY. Deleting a book deletes its key, so any stray
 * copy (a backup, an orphaned object) is unreadable.
 *
 * The associated data binds each ciphertext to its book and field, so a value
 * cannot be moved to another row and still decrypt.
 */
const IV = 12, TAG = 16

export function sealBytes(key: Buffer, plain: Uint8Array, aad: string): Buffer {
  const iv = randomBytes(IV)
  const c = createCipheriv('aes-256-gcm', key, iv)
  c.setAAD(Buffer.from(aad))
  const body = Buffer.concat([c.update(plain), c.final()])
  return Buffer.concat([iv, c.getAuthTag(), body])
}
export function openBytes(key: Buffer, sealed: Uint8Array, aad: string): Buffer {
  const b = Buffer.from(sealed.buffer, sealed.byteOffset, sealed.byteLength)
  const d = createDecipheriv('aes-256-gcm', key, b.subarray(0, IV))
  d.setAAD(Buffer.from(aad))
  d.setAuthTag(b.subarray(IV, IV + TAG))
  return Buffer.concat([d.update(b.subarray(IV + TAG)), d.final()])
}

export class Vault {
  constructor(readonly key: Buffer, readonly projectId: string) {}
  static create(projectId: string) {
    const key = randomBytes(32)
    return { vault: new Vault(key, projectId), wrapped: sealBytes(master(), key, `key:${projectId}`).toString('base64') }
  }
  static open(projectId: string, wrapped: string) {
    return new Vault(openBytes(master(), Buffer.from(wrapped, 'base64'), `key:${projectId}`), projectId)
  }
  seal(field: string, value: unknown) { return sealBytes(this.key, Buffer.from(JSON.stringify(value)), `${this.projectId}:${field}`) }
  open<T>(field: string, sealed: Uint8Array): T { return JSON.parse(openBytes(this.key, sealed, `${this.projectId}:${field}`).toString()) as T }
  maybe<T>(field: string, sealed: Uint8Array | null | undefined): T | null { return sealed ? this.open<T>(field, sealed) : null }
}
const master = () => Buffer.from(env().MASTER_KEY, 'base64')

/* Streaming format: 1 MiB frames, each [len u32][iv][tag][body]. The frame index
   and a final marker are authenticated, so reordering or truncation fails. */
const FRAME = 1 << 20
const frameAad = (scope: string, i: number, last: boolean) => `${scope}:${i}:${last ? 'end' : 'more'}`

export function encryptStream(key: Buffer, scope: string): Transform {
  let pending: Buffer[] = [], size = 0, index = 0
  const frame = (plain: Buffer, last: boolean) => {
    const s = sealBytes(key, plain, frameAad(scope, index++, last))
    const head = Buffer.alloc(5); head.writeUInt32BE(s.length); head[4] = last ? 1 : 0
    return Buffer.concat([head, s])
  }
  return new Transform({
    transform(chunk: Buffer, _e, cb: TransformCallback) {
      pending.push(chunk); size += chunk.length
      if (size > FRAME) {
        const all = Buffer.concat(pending); let o = 0
        while (all.length - o > FRAME) { this.push(frame(all.subarray(o, o + FRAME), false)); o += FRAME }
        pending = [all.subarray(o)]; size = all.length - o
      }
      cb()
    },
    flush(cb) { this.push(frame(Buffer.concat(pending), true)); cb() },
  })
}
export function decryptStream(key: Buffer, scope: string): Transform {
  let buf = Buffer.alloc(0), parts: Buffer[] = [], held = 0, index = 0, ended = false
  const drain = (t: Transform) => {
    for (;;) {
      if (buf.length < 5) return
      const len = buf.readUInt32BE(0)
      if (len > FRAME + 64) throw new Error('Corrupt encrypted object')
      if (buf.length < 5 + len) return
      const last = buf[4] === 1
      t.push(openBytes(key, buf.subarray(5, 5 + len), frameAad(scope, index++, last)))
      ended = last; buf = buf.subarray(5 + len)
    }
  }
  return new Transform({
    transform(chunk: Buffer, _e, cb) {
      try {
        parts.push(chunk); held += chunk.length
        const need = buf.length >= 5 ? 5 + buf.readUInt32BE(0) - buf.length : 5
        if (held >= need) { buf = Buffer.concat([buf, ...parts]); parts = []; held = 0; drain(this) }
        cb()
      } catch (e) { cb(e as Error) }
    },
    flush(cb) {
      try { buf = Buffer.concat([buf, ...parts]); drain(this); cb(ended && !buf.length ? null : new Error('Encrypted object is incomplete')) } catch (e) { cb(e as Error) }
    },
  })
}

const N = 1 << 15
const derive = (pw: string, salt: Buffer) => new Promise<Buffer>((ok, no) => scrypt(pw.normalize('NFKC'), salt, 32, { N, r: 8, p: 1, maxmem: 128 * N * 8 * 2 }, (e, k) => (e ? no(e) : ok(k))))
export async function hashPassword(pw: string) { const salt = randomBytes(16); return `scrypt$${salt.toString('base64')}$${(await derive(pw, salt)).toString('base64')}` }
export async function verifyPassword(pw: string, stored: string) {
  const [, salt, hash] = stored.split('$')
  return timingSafeEqual(await derive(pw, Buffer.from(salt!, 'base64')), Buffer.from(hash!, 'base64'))
}
export const newToken = () => randomBytes(32).toString('base64url')
export const digest = (s: string) => createHash('sha256').update(s).digest('hex')
