/**
 * Firma/verifica JWT **HS256** con `crypto` nativo — nessuna dipendenza esterna.
 * Claims applicativi: { sub, venueId, roles, iat, exp }.
 */

import { createHmac, timingSafeEqual } from 'node:crypto';

export interface JwtClaims {
  sub: string; // userId
  venueId: string;
  roles: string[];
  iat: number; // secondi epoch
  exp: number; // secondi epoch
  typ?: 'access' | 'refresh';
}

function b64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlJson(obj: unknown): string {
  return b64url(JSON.stringify(obj));
}

function fromB64url(s: string): Buffer {
  const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4));
  return Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/') + pad, 'base64');
}

function sign(data: string, secret: string): string {
  return b64url(createHmac('sha256', secret).update(data).digest());
}

/** Firma un JWT HS256. `claims` senza iat/exp: calcolati da `ttlSec`. */
export function signJwt(
  claims: Omit<JwtClaims, 'iat' | 'exp'>,
  secret: string,
  ttlSec: number,
  now: number = Math.floor(Date.now() / 1000),
): string {
  const header = { alg: 'HS256', typ: 'JWT' };
  const payload: JwtClaims = { ...claims, iat: now, exp: now + ttlSec };
  const head = `${b64urlJson(header)}.${b64urlJson(payload)}`;
  return `${head}.${sign(head, secret)}`;
}

export type VerifyResult =
  | { valid: true; claims: JwtClaims }
  | { valid: false; reason: 'format' | 'signature' | 'expired' | 'malformed' };

/** Verifica firma e scadenza. Confronto firma in tempo costante. */
export function verifyJwt(token: string, secret: string, now: number = Math.floor(Date.now() / 1000)): VerifyResult {
  const parts = (token ?? '').split('.');
  if (parts.length !== 3) return { valid: false, reason: 'format' };
  const [head, body, sig] = parts;

  const expected = sign(`${head}.${body}`, secret);
  const a = fromB64url(sig);
  const b = fromB64url(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { valid: false, reason: 'signature' };

  let claims: JwtClaims;
  try {
    claims = JSON.parse(fromB64url(body).toString('utf8'));
  } catch {
    return { valid: false, reason: 'malformed' };
  }
  if (!claims || typeof claims.exp !== 'number' || typeof claims.sub !== 'string') {
    return { valid: false, reason: 'malformed' };
  }
  if (now >= claims.exp) return { valid: false, reason: 'expired' };
  return { valid: true, claims };
}

/** Estrae il token da un header Authorization: Bearer xxx. */
export function parseBearer(header: string | undefined | null): string | null {
  if (!header) return null;
  const m = /^Bearer\s+(.+)$/i.exec(header.trim());
  return m ? m[1] : null;
}
