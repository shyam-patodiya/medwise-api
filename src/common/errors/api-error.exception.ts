import { HttpException } from '@nestjs/common';

/** The one error shape every API returns, so a screen can show the message beside the right field. */
export interface ApiErrorBody {
  code: string;
  field: string | null;
  message: string;
  /** Seconds to wait, on a limit that ends by itself. */
  retryAfterSec?: number;
}

/** Throw this from a service, e.g. new ApiException(422, 'BATCH_EXPIRED', 'This batch has expired.'). */
export class ApiException extends HttpException {
  constructor(
    status: number,
    readonly code: string,
    message: string,
    readonly field: string | null = null,
    readonly retryAfterSec?: number,
  ) {
    super(message, status);
  }
}
