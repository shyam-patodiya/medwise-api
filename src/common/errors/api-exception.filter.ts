import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';
import { DatabaseError } from 'pg';
import { ApiException, type ApiErrorBody } from './api-error.exception.js';

const CODE_BY_STATUS: Record<number, string> = {
  400: 'VALIDATION',
  401: 'NOT_SIGNED_IN',
  403: 'NOT_ALLOWED',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  422: 'RULE_REFUSED',
  429: 'TOO_MANY_ATTEMPTS',
};

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const { status, body } = this.toResponse(exception);
    response.status(status).json(body);
  }

  private toResponse(exception: unknown): {
    status: number;
    body: ApiErrorBody;
  } {
    if (exception instanceof ApiException) {
      const { code, field, message, retryAfterSec } = exception;
      return {
        status: exception.getStatus(),
        body: { code, field, message, retryAfterSec },
      };
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const code = CODE_BY_STATUS[status] ?? 'ERROR';
      return {
        status,
        body: { code, field: null, message: exception.message },
      };
    }
    if (exception instanceof DatabaseError) {
      return this.fromDatabase(exception);
    }
    this.logger.error(
      exception instanceof Error ? exception.stack : String(exception),
    );
    return this.unexpected();
  }

  /** Raw database text never reaches the screen, and row values never reach the log. */
  private fromDatabase(error: DatabaseError): {
    status: number;
    body: ApiErrorBody;
  } {
    this.logger.error(
      `Database error ${error.code} table=${error.table ?? '-'} constraint=${error.constraint ?? '-'}`,
    );
    switch (error.code) {
      case '23505': // unique_violation
        return {
          status: 409,
          body: {
            code: 'DUPLICATE',
            field: null,
            message: 'This record already exists.',
          },
        };
      case '23514': // check_violation
      case 'P0001': // raised by a rule in schema.sql
        return {
          status: 422,
          body: {
            code: 'RULE_REFUSED',
            field: null,
            message: 'A business rule does not allow this change.',
          },
        };
      default:
        return this.unexpected();
    }
  }

  private unexpected(): { status: number; body: ApiErrorBody } {
    return {
      status: 500,
      body: {
        code: 'UNEXPECTED',
        field: null,
        message: 'The server could not finish this request. Please try again.',
      },
    };
  }
}
