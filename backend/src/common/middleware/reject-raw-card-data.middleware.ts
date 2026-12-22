import { BadRequestException, Injectable, NestMiddleware } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';
import { FORBIDDEN_PAYMENT_KEYS } from '../constants/state-machines';

function containsForbiddenKey(value: unknown, depth = 0): string | null {
  if (depth > 8 || value === null || typeof value !== 'object') return null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const hit = containsForbiddenKey(item, depth + 1);
      if (hit) return hit;
    }
    return null;
  }
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_PAYMENT_KEYS.has(k.toLowerCase())) return k;
    const hit = containsForbiddenKey(v, depth + 1);
    if (hit) return hit;
  }
  return null;
}

/**
 * Defense-in-depth middleware enforcing the PCI-DSS boundary:
 * raw card numbers, CVVs, PINs, and magnetic-stripe data are rejected immediately.
 */
@Injectable()
export class RejectRawCardDataMiddleware implements NestMiddleware {
  use(req: Request, _res: Response, next: NextFunction): void {
    if (req.body && typeof req.body === 'object') {
      const hit = containsForbiddenKey(req.body);
      if (hit) {
        throw new BadRequestException({
          code: 'RAW_CARD_DATA_FORBIDDEN',
          message: `Raw payment credential field "${hit}" is strictly forbidden. Use licensed payment-provider tokenization.`,
        });
      }
    }
    next();
  }
}
