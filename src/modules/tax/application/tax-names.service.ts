import { Injectable } from '@nestjs/common';
import type { ClientBase } from 'pg';
import { DatabaseService } from '../../../database/database.service.js';
import { AuditService } from '../../audit/application/audit.service.js';
import {
  dbContext,
  type AuthContext,
} from '../../auth/application/auth-context.js';
import { StoreAccessService } from '../../store/application/store-access.service.js';
import type {
  RequestNameDto,
  TaxDecisionDto,
} from '../api/dto/tax-inputs.dto.js';
import { conflict, onField, unknown } from './tax-errors.js';
import { TaxRecordsService } from './tax-records.service.js';
import { sameName } from './tax-values.js';

/** A change of the statutory name (BR-38). The present name stays until Logicwise has checked the evidence. */
@Injectable()
export class TaxNamesService {
  constructor(
    private readonly database: DatabaseService,
    private readonly records: TaxRecordsService,
    private readonly stores: StoreAccessService,
    private readonly audit: AuditService,
  ) {}

  request(auth: AuthContext, entityId: string, dto: RequestNameDto) {
    return this.database.withContext(dbContext(auth), async (client) => {
      const [entity] = await this.records.entities(client, {
        id: entityId,
        active: true,
      });
      if (!entity) throw unknown('This legal entity');
      if (sameName(dto.legalName, entity.legalName))
        throw onField('legalName', 'This is the present name.');
      if (dto.evidence.date > (await this.records.today(client)))
        throw onField('date', 'The date cannot be in the future.');
      if (!dto.evidence.scan) throw onField('scan', 'Add the document.');
      if (!dto.samePan) {
        throw onField(
          'samePan',
          'With another PAN this is another legal entity, and the present one is not renamed. Contact Logicwise.',
        );
      }
      const { rows } = await client
        .query(
          `INSERT INTO legal_name_change (org_id, legal_entity_id, from_name, to_name, effective_from, evidence, note, submitted_by_name)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
          [
            auth.orgId,
            entityId,
            entity.legalName,
            dto.legalName,
            dto.effectiveFrom,
            JSON.stringify(dto.evidence),
            dto.note,
            auth.user.name,
          ],
        )
        .catch((failure: { constraint?: string }) => {
          throw failure.constraint === 'legal_name_change_one_waiting'
            ? conflict(
                'ALREADY_WAITING',
                'A change of the legal name is already waiting. Withdraw it first.',
              )
            : failure;
        });
      const id = rows[0].id as string;
      await this.log(
        client,
        auth,
        auth.orgId!,
        id,
        `Asked to change the legal name to ${dto.legalName}`,
      );
      return this.one(client, id);
    });
  }

  withdraw(auth: AuthContext, id: string): Promise<void> {
    return this.database.withContext(dbContext(auth), async (client) => {
      await this.waiting(client, id);
      await client.query(
        'UPDATE legal_name_change SET withdrawn_at = now(), withdrawn_by_name = $2 WHERE id = $1',
        [id, auth.user.name],
      );
      await this.log(
        client,
        auth,
        auth.orgId!,
        id,
        'Withdrew the change of the legal name',
      );
    });
  }

  /** For Logicwise: the requests waiting for a check, of every account. */
  checks() {
    return this.database.withPlatform((client) =>
      this.records
        .nameChanges(client, { waiting: true })
        .then((rows) => this.named(client, rows)),
    );
  }

  decide(
    auth: AuthContext,
    id: string,
    dto: TaxDecisionDto,
    ipAddress?: string,
  ) {
    return this.database.withPlatform(async (client) => {
      const change = await this.waiting(client, id);
      let usedFrom: string | null = null;
      if (!dto.ok) {
        if (!dto.note) throw onField('note', 'Say what is missing.');
      } else {
        if (!dto.complete)
          throw onField('complete', 'Confirm that the evidence is complete.');
        const found = dto.verification;
        if (!found)
          throw onField('source', 'Look it up and record what you found.');
        const today = await this.records.today(client);
        if (found.source === 'other' && !found.sourceName)
          throw onField('sourceName', 'Name the approved source.');
        if (found.checkedOn > today)
          throw onField('checkedOn', 'The date cannot be in the future.');
        if (found.state === 'suspended' || found.state === 'cancelled') {
          throw onField(
            'foundState',
            `A registration shown as ${found.state} cannot be put in use. Send it back.`,
          );
        }
        if (!sameName(found.legalName, change.to)) {
          throw onField(
            'foundName',
            `The official source shows another name than ${change.to}. Send it back.`,
          );
        }
        // Never before today: entries already saved keep the name they were saved with.
        usedFrom = change.effectiveFrom > today ? change.effectiveFrom : today;
        await client.query(
          'INSERT INTO legal_entity_name (org_id, legal_entity_id, name, used_from) VALUES ($1, $2, $3, $4)',
          [change.accountId, change.legalEntityId, change.to, usedFrom],
        );
      }
      await client.query(
        `UPDATE legal_name_change SET checked_at = now(), checked_by_name = $2, check_ok = $3, check_note = $4,
           verification = $5, used_from = $6
         WHERE id = $1`,
        [
          id,
          auth.user.name,
          dto.ok,
          dto.note,
          dto.ok ? JSON.stringify(dto.verification) : null,
          usedFrom,
        ],
      );
      await this.log(
        client,
        auth,
        change.accountId,
        id,
        dto.ok
          ? `Legal name changed to ${change.to}`
          : 'Sent the change of the legal name back',
        ipAddress,
      );
      return this.one(client, id);
    });
  }

  private async one(client: ClientBase, id: string) {
    const [view] = await this.named(
      client,
      await this.records.nameChanges(client, { id }),
    );
    return view;
  }

  private async waiting(client: ClientBase, id: string) {
    await client.query(
      'SELECT id FROM legal_name_change WHERE id = $1 FOR UPDATE',
      [id],
    );
    const [change] = await this.records.nameChanges(client, { id });
    if (!change) throw unknown('This request');
    if (change.check || change.withdrawn)
      throw conflict(
        'ALREADY_DECIDED',
        'This was already checked or withdrawn.',
      );
    return change;
  }

  private async named(
    client: ClientBase,
    rows: Awaited<ReturnType<TaxRecordsService['nameChanges']>>,
  ) {
    const accounts = await this.stores.accountNames(
      client,
      rows.map((r) => r.accountId),
    );
    const views = [];
    for (const { accountId, ...change } of rows) {
      const registrations = await this.records.registrations(client, {
        entityId: change.legalEntityId,
      });
      views.push({
        ...change,
        accountName: accounts.get(accountId) ?? '',
        gstins: registrations.map((r) => r.gstin),
      });
    }
    return views;
  }

  private log(
    client: ClientBase,
    auth: AuthContext,
    orgId: string,
    id: string,
    action: string,
    ipAddress?: string,
  ) {
    return this.audit.write(client, {
      orgId,
      userId: auth.user.id,
      eventType: 'tax',
      action,
      entityType: 'legal_name_change',
      entityId: id,
      ipAddress,
    });
  }
}
