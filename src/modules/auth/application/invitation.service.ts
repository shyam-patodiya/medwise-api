import { Injectable } from '@nestjs/common';
import { ApiException } from '../../../common/errors/api-error.exception.js';
import { maskContact } from '../../../common/security/mask.js';
import { hashSecret } from '../../../common/security/secret-hash.js';
import { DatabaseService } from '../../../database/database.service.js';
import { AuditService } from '../../audit/application/audit.service.js';
import { StoreAccessService } from '../../store/application/store-access.service.js';
import { UserSignInService } from '../../user/application/user-sign-in.service.js';
import type {
  ContactDto,
  InvitationVerifyDto,
} from '../api/dto/account.dto.js';
import { CodesService, RESEND_SECONDS } from './codes.service.js';
import { normalise } from './contacts.js';
import { SessionService } from './session.service.js';

const DEFAULT_PIN_LENGTH = 4;

const notOpen = () =>
  new ApiException(
    422,
    'INVITATION_NOT_OPEN',
    'There is no open invitation for this contact. Ask to be invited again.',
  );

/** DEC-54 (5): an invited person confirms a contact and sets a PIN. Nobody does it for them. */
@Injectable()
export class InvitationService {
  constructor(
    private readonly database: DatabaseService,
    private readonly users: UserSignInService,
    private readonly codes: CodesService,
    private readonly sessions: SessionService,
    private readonly stores: StoreAccessService,
    private readonly audit: AuditService,
  ) {}

  /** Answers the same whether or not there is an invitation. */
  async start(dto: ContactDto) {
    const to = normalise(dto.type, dto.value);
    const user = await this.invited(dto.type, to);
    await this.codes.send(
      { purpose: 'invitation', requestId: user?.invitationId, to },
      dto.type,
      () => !!user,
    );
    return { resendAfterSeconds: RESEND_SECONDS };
  }

  async verify(dto: InvitationVerifyDto, ip?: string) {
    const to = normalise(dto.type, dto.value);
    const user = await this.invited(dto.type, to);
    const codeId = await this.codes.check(
      { purpose: 'invitation', requestId: user?.invitationId, to },
      dto.code,
    );
    if (!user) throw notOpen();
    await this.checkPinLength(user.id, dto.pin);
    const hash = await hashSecret(dto.pin);
    await this.database.withAuth(async (client) => {
      await this.codes.consume(client, codeId);
      const done = await this.users.activate(
        client,
        user.id,
        user.invitationId,
        dto.type,
        hash,
      );
      if (!done) throw notOpen();
      await this.audit.write(client, {
        orgId: user.orgId,
        userId: user.id,
        eventType: 'user',
        action: `Accepted the invitation and confirmed ${maskContact(to)}`,
        entityType: 'app_user',
        entityId: user.id,
        ipAddress: ip,
      });
    });
  }

  private invited(type: 'mobile' | 'email', to: string) {
    return this.database.withAuth((client) =>
      this.users.findInvited(client, type, to),
    );
  }

  private async checkPinLength(userId: string, pin: string): Promise<void> {
    const user = await this.database.withAuth((client) =>
      this.users.findById(client, userId),
    );
    const { context } = await this.sessions.load(user!, null);
    const storeId = context.stores[0]?.id;
    const length = storeId
      ? await this.database.withContext(
          { orgId: context.orgId!, userId, storeIds: [storeId] },
          (client) => this.stores.pinLength(client, storeId),
        )
      : DEFAULT_PIN_LENGTH;
    if (pin.length !== length) {
      throw new ApiException(
        400,
        'VALIDATION',
        `The PIN must be ${length} digits.`,
        'pin',
      );
    }
  }
}
