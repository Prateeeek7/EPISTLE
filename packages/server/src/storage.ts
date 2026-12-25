import { CreateBucketCommand, DeleteObjectsCommand, GetObjectCommand, HeadBucketCommand, ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3'
import { Upload } from '@aws-sdk/lib-storage'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { decryptStream, encryptStream, type Vault } from './crypto'
import { env } from './env'

let client: S3Client | undefined
const s3 = () => (client ??= new S3Client({ endpoint: env().S3_ENDPOINT, region: env().S3_REGION, forcePathStyle: true, credentials: { accessKeyId: env().S3_ACCESS_KEY, secretAccessKey: env().S3_SECRET_KEY }, requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED' }))
const Bucket = () => env().S3_BUCKET

export async function ensureBucket() {
  try { await s3().send(new HeadBucketCommand({ Bucket: Bucket() })) } catch { await s3().send(new CreateBucketCommand({ Bucket: Bucket() })) }
}
/** Objects are encrypted before they leave this process; the store only ever sees ciphertext. */
export async function putObject(vault: Vault, name: string, source: Readable | Uint8Array): Promise<string> {
  const Key = `${vault.projectId}/${name}`
  const enc = encryptStream(vault.key, Key)
  const src = source instanceof Uint8Array ? Readable.from([Buffer.from(source)]) : source
  const up = new Upload({ client: s3(), params: { Bucket: Bucket(), Key, Body: enc, ContentType: 'application/octet-stream' }, partSize: 8 << 20, queueSize: 3 })
  const feeding = pipeline(src, enc).catch(async (e) => { await up.abort().catch(() => {}); throw e })
  await Promise.all([feeding, up.done()])
  return Key
}
export async function getObject(vault: Vault, Key: string): Promise<Readable> {
  if (!Key.startsWith(`${vault.projectId}/`)) throw new Error('Object belongs to another book')
  const r = await s3().send(new GetObjectCommand({ Bucket: Bucket(), Key }))
  const dec = decryptStream(vault.key, Key)
  pipeline(r.Body as Readable, dec).catch(() => {})
  return dec
}
export async function readObject(vault: Vault, key: string): Promise<Buffer> {
  const out: Buffer[] = []
  for await (const c of await getObject(vault, key)) out.push(c as Buffer)
  return Buffer.concat(out)
}
export async function deletePrefix(prefix: string) {
  if (!/^[0-9a-f-]{36}\//.test(prefix)) throw new Error('Refusing to delete outside a single book')
  let ContinuationToken: string | undefined, n = 0
  do {
    const r = await s3().send(new ListObjectsV2Command({ Bucket: Bucket(), Prefix: prefix, ContinuationToken }))
    const Objects = (r.Contents ?? []).map((o) => ({ Key: o.Key! }))
    if (Objects.length) { await s3().send(new DeleteObjectsCommand({ Bucket: Bucket(), Delete: { Objects } })); n += Objects.length }
    ContinuationToken = r.IsTruncated ? r.NextContinuationToken : undefined
  } while (ContinuationToken)
  return n
}
export const deleteObject = (key: string) => s3().send(new DeleteObjectsCommand({ Bucket: Bucket(), Delete: { Objects: [{ Key: key }] } }))
