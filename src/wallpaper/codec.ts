/**
 * How a wallpaper is kept on the server without the server being able to read
 * it at rest.
 *
 * Everything comes from one secret, made in the browser, which is the last
 * part of the wallpaper address:
 *
 *   record id = SHA-256("id" + secret)    where the server files it
 *   key       = SHA-256("key" + secret)   what it is encrypted under (AES-GCM)
 *
 * The browser encrypts before it uploads, and uploads to the record id, so the
 * server stores ciphertext under a name that gives the secret away no more
 * than any hash does. It sees the secret only while someone is fetching the
 * picture, which it has to draw. A copy of the storage alone shows nothing.
 *
 * Changing or deleting the record takes a second secret, the edit key, which
 * never appears in any address. The server keeps only its hash.
 *
 * Web Crypto throughout, which the browser and the Worker both have.
 */
import { packWallpaperData, unpackWallpaperData, WallpaperData } from './data';

/** 24 random bytes. */
export const SECRET = /^[A-Za-z0-9_-]{32}$/;
/** A SHA-256: record ids, and edit keys (32 random bytes), look alike. */
export const TOKEN_43 = /^[A-Za-z0-9_-]{43}$/;

/** What a browser needs to own a wallpaper: the secret in its address, and the key that lets it change it. */
export interface LinkKeys {
  secret: string;
  editKey: string;
}

/** The two keys, from storage or a backup file, or null if they are not keys. */
export function readLinkKeys(value: unknown): LinkKeys | null {
  if (typeof value !== 'object' || value === null) return null;
  const { secret, editKey } = value as Partial<LinkKeys>;
  if (typeof secret !== 'string' || !SECRET.test(secret)) return null;
  if (typeof editKey !== 'string' || !TOKEN_43.test(editKey)) return null;
  return { secret, editKey };
}

const IV_BYTES = 12;
const TAG_BYTES = 16;
/**
 * The largest calendar there can be, a thousand milestones, packs to just
 * over 40 KB. Nothing larger is a wallpaper, so nothing larger is stored.
 */
export const MAX_BLOB_BYTES = 42 * 1024;
export const MIN_BLOB_BYTES = IV_BYTES + TAG_BYTES + 1;

export function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function randomToken(bytes: number): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(bytes)));
}

export const newSecret = (): string => randomToken(24);
export const newEditKey = (): string => randomToken(32);

async function sha256(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

export async function recordIdOf(secret: string): Promise<string> {
  return toBase64Url(await sha256(`yliw wallpaper id\n${secret}`));
}

export async function editHashOf(editKey: string): Promise<string> {
  return toBase64Url(await sha256(`yliw wallpaper edit\n${editKey}`));
}

async function keyOf(secret: string, usage: 'encrypt' | 'decrypt'): Promise<CryptoKey> {
  const raw = await sha256(`yliw wallpaper key\n${secret}`);
  return crypto.subtle.importKey('raw', raw as BufferSource, 'AES-GCM', false, [usage]);
}

/** Encrypt for upload: a fresh 12-byte nonce, then the ciphertext and its tag. */
export async function seal(secret: string, data: WallpaperData): Promise<Uint8Array> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const text = new TextEncoder().encode(packWallpaperData(data));
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyOf(secret, 'encrypt'), text);
  const blob = new Uint8Array(IV_BYTES + sealed.byteLength);
  blob.set(iv);
  blob.set(new Uint8Array(sealed), IV_BYTES);
  return blob;
}

/** Decrypt and check a stored record. Null if it is not a wallpaper made with this secret. */
export async function unseal(secret: string, blob: Uint8Array): Promise<WallpaperData | null> {
  if (blob.length < MIN_BLOB_BYTES || blob.length > MAX_BLOB_BYTES) return null;
  try {
    const opened = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: blob.subarray(0, IV_BYTES) as BufferSource },
      await keyOf(secret, 'decrypt'),
      blob.subarray(IV_BYTES) as BufferSource
    );
    return unpackWallpaperData(new TextDecoder('utf-8', { fatal: true }).decode(opened));
  } catch {
    return null;
  }
}
