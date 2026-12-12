import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const expected = Buffer.from(parts[2], 'hex');
  const actual = scryptSync(password, parts[1], 64);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

export function tokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function checkinCode(): string {
  return randomBytes(3).toString('hex').toUpperCase();
}

export type ImageKind = 'png' | 'jpeg' | 'webp';

/** Confere os magic bytes; nunca confia na extensão nem no MIME declarado. */
export function imageKind(bytes: Buffer): ImageKind | null {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP') return 'webp';
  return null;
}

const MAX_IMAGE_BYTES = 1_500_000;

/** Valida um data URL de imagem (foto de clube/quadra) e devolve o próprio data URL normalizado. */
export function validateImageDataUrl(value: string): string {
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(value);
  if (!match) throw new Error('Envie uma imagem PNG, JPEG ou WebP.');
  const bytes = Buffer.from(match[2], 'base64');
  if (bytes.length === 0 || bytes.length > MAX_IMAGE_BYTES) throw new Error('A imagem precisa ter até 1,5 MB.');
  const kind = imageKind(bytes);
  if (!kind || kind !== match[1]) throw new Error('O arquivo não é a imagem que declara ser.');
  return `data:image/${kind};base64,${bytes.toString('base64')}`;
}
