import {
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ApiException } from '../../../common/errors/api-error.exception.js';
import type { AuthRequest } from '../application/auth-context.js';
import { SessionService } from '../application/session.service.js';
import { ALLOW_WHEN_LOCKED } from './allow-when-locked.decorator.js';
import { PLATFORM_ONLY } from './platform-only.decorator.js';
import { BEFORE_ANY_STORE } from './before-any-store.decorator.js';
import { OWNER_ONLY } from './owner-only.decorator.js';
import { IS_PUBLIC } from './public.decorator.js';
import {
  PERMISSION,
  type RequiredPermission,
} from './require-permission.decorator.js';

/** Global: every route needs a session unless it is marked @Public(). */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) {
      return true;
    }
    const request = context.switchToHttp().getRequest<AuthRequest>();
    const [scheme, token] = (request.headers.authorization ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) {
      throw new ApiException(401, 'NOT_SIGNED_IN', 'Sign in to continue.');
    }
    const auth = await this.sessions.resolve(token, request.ip);
    request.auth = auth;

    if (
      auth.locked &&
      !this.reflector.getAllAndOverride<boolean>(ALLOW_WHEN_LOCKED, targets)
    ) {
      throw new ApiException(403, 'COUNTER_LOCKED', 'The counter is locked.');
    }

    const needed = this.reflector.getAllAndOverride<RequiredPermission[]>(
      PERMISSION,
      targets,
    );
    const ownerOnly = this.reflector.getAllAndOverride<boolean>(
      OWNER_ONLY,
      targets,
    );
    if (this.reflector.getAllAndOverride<boolean>(PLATFORM_ONLY, targets)) {
      if (auth.user.isPlatform) return true;
      await this.sessions.recordBlocked(
        auth,
        'Refused a console action',
        request.ip,
      );
      throw new ApiException(
        403,
        'NO_PERMISSION',
        'You do not have permission to do this.',
      );
    }
    if (!needed && !ownerOnly) return true;
    const firstStore =
      auth.isOwner &&
      auth.stores.length === 0 &&
      this.reflector.getAllAndOverride<boolean>(BEFORE_ANY_STORE, targets);
    if (!auth.storeId && !firstStore) {
      throw new ApiException(403, 'STORE_NOT_CHOSEN', 'Choose a store first.');
    }
    const refused =
      ownerOnly && !auth.isOwner
        ? 'Refused an Owner-only action'
        : needed &&
            !needed.some((n) => auth.rights[n.module]?.includes(n.action))
          ? `Refused ${needed.map((n) => `${n.module}.${n.action}`).join(' or ')}`
          : null;
    if (refused) {
      await this.sessions.recordBlocked(auth, refused, request.ip);
      throw new ApiException(
        403,
        'NO_PERMISSION',
        'You do not have permission to do this.',
      );
    }
    return true;
  }
}
