import { SignJWT, jwtVerify } from 'jose';
import { config } from '../config.js';

const key = new TextEncoder().encode(config.jwtSecret);

export type TokenKind = 'access' | 'agent-login';

export interface AccessClaims { sub: string; kind: TokenKind }

export async function issueToken(userId: string, kind: TokenKind, ttlSec: number): Promise<string> {
  return new SignJWT({ kind })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(userId)
    .setIssuedAt()
    .setIssuer('dropallnight')
    .setExpirationTime(Math.floor(Date.now() / 1000) + ttlSec)
    .sign(key);
}

export async function verifyToken(token: string, kind: TokenKind): Promise<AccessClaims | null> {
  try {
    const { payload } = await jwtVerify(token, key, { issuer: 'dropallnight' });
    if (payload.kind !== kind || typeof payload.sub !== 'string') return null;
    return { sub: payload.sub, kind };
  } catch {
    return null;
  }
}
