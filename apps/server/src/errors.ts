export type ErrorCode = 'unauthorized' | 'forbidden' | 'not_found' | 'validation' | 'conflict' | 'rate_limited' | 'internal';

export class HttpError extends Error {
  constructor(public status: number, public code: ErrorCode, message: string, public details?: unknown) {
    super(message);
  }
}

export const unauthorized = (m = 'Oturum gerekli.') => new HttpError(401, 'unauthorized', m);
export const forbidden = (m = 'Bu işlem için yetkiniz yok.') => new HttpError(403, 'forbidden', m);
export const notFound = (m = 'Bulunamadı.') => new HttpError(404, 'not_found', m);
export const conflict = (m: string) => new HttpError(409, 'conflict', m);
export const validation = (m: string, details?: unknown) => new HttpError(400, 'validation', m, details);
