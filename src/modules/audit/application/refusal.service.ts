import { Injectable } from '@nestjs/common';
import { ApiException } from '../../../common/errors/api-error.exception.js';
import { DatabaseService } from '../../../database/database.service.js';
import type { AuthContext } from '../../auth/application/auth-context.js';
import { AuditService } from './audit.service.js';

/** Refuses a rule-breaking call with 403 and logs it in its own transaction, so it survives the rollback. */
@Injectable()
export class RefusalService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  async refuse(auth: AuthContext, message: string): Promise<never> {
    await this.database.withAuth((client) =>
      this.audit.write(client, {
        orgId: auth.orgId,
        storeId: auth.storeId,
        userId: auth.user.id,
        eventType: 'blocked',
        action: `Refused: ${message}`,
      }),
    );
    throw new ApiException(403, 'NO_PERMISSION', message);
  }
}
