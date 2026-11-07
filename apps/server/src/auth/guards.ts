import type { FastifyReply, FastifyRequest } from 'fastify';
import type { StoreRole } from '@dropallnight/shared';
import { prisma } from '../db.js';
import { forbidden, notFound, unauthorized } from '../errors.js';
import { verifyToken } from './jwt.js';

declare module 'fastify' {
  interface FastifyRequest {
    userId?: string;
    storeRole?: StoreRole;
  }
}

const RANK: Record<StoreRole, number> = { viewer: 1, admin: 2, owner: 3 };

export function bearer(req: FastifyRequest): string | null {
  const h = req.headers.authorization;
  if (!h || !h.startsWith('Bearer ')) return null;
  return h.slice(7).trim() || null;
}

export async function requireUser(req: FastifyRequest, _reply: FastifyReply): Promise<void> {
  const token = bearer(req);
  if (!token) throw unauthorized();
  const claims = await verifyToken(token, 'access');
  if (!claims) throw unauthorized('Oturum süresi dolmuş.');
  req.userId = claims.sub;
}

export function requireStoreMember(minRole: StoreRole = 'viewer') {
  return async (req: FastifyRequest, reply: FastifyReply): Promise<void> => {
    if (!req.userId) await requireUser(req, reply);
    const storeId = (req.params as { storeId?: string }).storeId;
    if (!storeId) throw notFound();
    const member = await prisma.storeMember.findUnique({ where: { storeId_userId: { storeId, userId: req.userId! } } });
    if (!member) throw notFound('Mağaza bulunamadı.');
    const role = member.role as StoreRole;
    if (RANK[role] < RANK[minRole]) throw forbidden();
    req.storeRole = role;
  };
}
