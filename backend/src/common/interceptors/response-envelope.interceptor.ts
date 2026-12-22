import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Request } from 'express';
import { Observable, map } from 'rxjs';

export interface ApiSuccessEnvelope<T> {
  success: true;
  data: T;
  message: string;
  requestId: string;
}

@Injectable()
export class ResponseEnvelopeInterceptor<T> implements NestInterceptor<T, ApiSuccessEnvelope<T>> {
  intercept(context: ExecutionContext, next: CallHandler<T>): Observable<ApiSuccessEnvelope<T>> {
    const req = context.switchToHttp().getRequest<Request & { requestId?: string }>();
    const requestId = req.requestId ?? 'unknown';

    return next.handle().pipe(
      map((payload: unknown) => {
        let data = payload as T;
        let message = 'Operation completed';

        if (
          payload !== null &&
          typeof payload === 'object' &&
          '__message' in (payload as Record<string, unknown>) &&
          '__data' in (payload as Record<string, unknown>)
        ) {
          const wrapped = payload as { __message: string; __data: T };
          message = wrapped.__message;
          data = wrapped.__data;
        }

        return {
          success: true as const,
          data,
          message,
          requestId,
        };
      }),
    );
  }
}

export function withMessage<T>(data: T, message: string) {
  return { __data: data, __message: message };
}
