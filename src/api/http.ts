/**
 * HTTP qatlamining kichik yordamchilari: xato turlari, javob o'rami va
 * so'rov parametrlarini o'qish. Bu generic CRUD abstraksiyasi EMAS —
 * shunchaki har bir route'da takrorlanadigan parsing va xato kodlari.
 */

import type { Request, Response } from 'express';
import { parseUtcDate } from '../domain/period';
import type { Period } from '../domain/period';

export class BadRequest extends Error {} // 400
export class NotFound extends Error {} // 404
export class Conflict extends Error {} // 409 — qoida buzilgan (yopilgan oy, bog'liq yozuv)

const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

function statusOf(error: unknown): number {
  if (error instanceof BadRequest) return 400;
  if (error instanceof NotFound) return 404;
  if (error instanceof Conflict) return 409;
  return 500;
}

/** Har javobga meta.elapsedMs qo'shadi va xatoni toza JSON'ga aylantiradi. */
export function handle(fn: (req: Request) => Promise<Record<string, unknown>>) {
  return async (req: Request, res: Response): Promise<void> => {
    const startedAt = process.hrtime.bigint();
    const elapsed = () => Math.round(Number(process.hrtime.bigint() - startedAt) / 1e4) / 100;
    try {
      const data = await fn(req);
      res.json({ ...data, meta: { elapsedMs: elapsed() } });
    } catch (error) {
      res.status(statusOf(error)).json({
        error: error instanceof Error ? error.message : String(error),
        meta: { elapsedMs: elapsed() },
      });
    }
  };
}

// ─── So'rov parametrlari ─────────────────────────────────────────────────────

export function requirePeriod(req: Request): Period {
  const period = String(req.query.period ?? '');
  if (!PERIOD_RE.test(period)) {
    throw new BadRequest(`period 'YYYY-MM' formatida bo'lishi kerak, olindi: '${period}'`);
  }
  return period;
}

export function periodParam(value: string): Period {
  if (!PERIOD_RE.test(value)) {
    throw new BadRequest(`period 'YYYY-MM' formatida bo'lishi kerak, olindi: '${value}'`);
  }
  return value;
}

export function requireAsOf(req: Request): Date {
  const asOf = String(req.query.asOf ?? '');
  try {
    return parseUtcDate(asOf);
  } catch {
    throw new BadRequest(`asOf 'YYYY-MM-DD' formatida bo'lishi kerak, olindi: '${asOf}'`);
  }
}

export function queryInt(req: Request, name: string, fallback: number, max = 500): number {
  const raw = req.query[name];
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) {
    throw new BadRequest(`${name} manfiy bo'lmagan butun son bo'lishi kerak, olindi: '${raw}'`);
  }
  return Math.min(value, max);
}

// ─── So'rov tanasi (body) ────────────────────────────────────────────────────

type Body = Record<string, unknown>;

export function body(req: Request): Body {
  if (!req.body || typeof req.body !== 'object') {
    throw new BadRequest('JSON body kutilgan edi');
  }
  return req.body as Body;
}

export function str(source: Body, field: string, options?: { optional?: boolean }): string {
  const value = source[field];
  if (value === undefined || value === null || value === '') {
    if (options?.optional) return '';
    throw new BadRequest(`'${field}' maydoni majburiy`);
  }
  if (typeof value !== 'string') throw new BadRequest(`'${field}' matn bo'lishi kerak`);
  return value.trim();
}

/** Summani TIYINDA o'qiydi — butun son, musbat. */
export function tiyin(source: Body, field: string, options?: { allowZero?: boolean }): number {
  const value = source[field];
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new BadRequest(
      `'${field}' tiyinda butun son bo'lishi kerak (1 so'm = 100 tiyin), olindi: ${String(value)}`,
    );
  }
  if (value < 0) throw new BadRequest(`'${field}' manfiy bo'lmasligi kerak`);
  if (value === 0 && !options?.allowZero) throw new BadRequest(`'${field}' noldan katta bo'lishi kerak`);
  return value;
}

export function int(source: Body, field: string, min: number, max: number, fallback?: number): number {
  const value = source[field];
  if (value === undefined || value === null) {
    if (fallback !== undefined) return fallback;
    throw new BadRequest(`'${field}' maydoni majburiy`);
  }
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new BadRequest(`'${field}' ${min}..${max} oralig'ida butun son bo'lishi kerak`);
  }
  return value;
}

export function bool(source: Body, field: string, fallback: boolean): boolean {
  const value = source[field];
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'boolean') throw new BadRequest(`'${field}' true/false bo'lishi kerak`);
  return value;
}

/** 'YYYY-MM-DD' → UTC yarim tundagi Date. */
export function date(source: Body, field: string): Date {
  const value = str(source, field);
  try {
    return parseUtcDate(value);
  } catch {
    throw new BadRequest(`'${field}' 'YYYY-MM-DD' formatida bo'lishi kerak, olindi: '${value}'`);
  }
}

export function oneOf<T extends string>(
  source: Body,
  field: string,
  allowed: readonly T[],
  fallback?: T,
): T {
  const value = source[field];
  if (value === undefined || value === null || value === '') {
    if (fallback !== undefined) return fallback;
    throw new BadRequest(`'${field}' maydoni majburiy (${allowed.join(' | ')})`);
  }
  if (typeof value !== 'string' || !allowed.includes(value as T)) {
    throw new BadRequest(`'${field}' quyidagilardan biri bo'lishi kerak: ${allowed.join(' | ')}`);
  }
  return value as T;
}
