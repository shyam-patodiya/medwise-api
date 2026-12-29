import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { AuthContext, AuthRequest } from '../application/auth-context.js';

export const CurrentAuth = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthContext =>
    context.switchToHttp().getRequest<AuthRequest>().auth!,
);
