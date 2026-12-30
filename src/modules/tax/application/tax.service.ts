import { Injectable } from '@nestjs/common';
import type { ClientBase } from 'pg';
import { DatabaseService } from '../../../database/database.service.js';
import { AuditService } from '../../audit/application/audit.service.js';
import {
  dbContext,
  type AuthContext,
} from '../../auth/application/auth-context.js';
import { StoreAccessService } from '../../store/application/store-access.service.js';
import type { SubmitTaxStatusDto } from '../api/dto/tax-inputs.dto.js';
import { conflict, onField, unknown } from './tax-errors.js';
import { TaxRecordsService } from './tax-records.service.js';
import { GSTIN, panOfGstin, stateOfGstin } from './tax-values.js';

/** The Owner's side of ORG-06, for the chosen store. */
@Injectable()
export class TaxService {
  constructor(
    private readonly database: DatabaseService,
    private readonly records: TaxRecordsService,
    private readonly stores: StoreAccessService,
    private readonly audit: AuditService,
  ) {}

  posting(auth: AuthContext) {
    const storeId = chosen(auth);
    return this.run(auth, (client) => this.records.posting(client, storeId));
  }

  overview(auth: AuthContext) {
    const storeId = chosen(auth);
    return this.run(auth, async (client) => {
      const [entity] = await this.records.entities(client, { active: true });
      const today = await this.records.today(client);
      const registrations = entity
        ? await this.records.registrations(client, { entityId: entity.id })
        : [];
      const used = await client.query(
        `SELECT gst_registration_id AS id, store_id AS "storeId" FROM store_tax_profile
         WHERE check_ok AND from_date <= $1 AND (to_date IS NULL OR to_date >= $1)`,
        [today],
      );
      const nameOf = (id: string) =>
        auth.stores.find((s) => s.id === id)?.name ?? '';
      const profiles = await this.records.profiles(client, storeId);
      const views = [];
      for (const profile of profiles)
        views.push(await this.records.view(client, profile));
      return {
        entity: entity ?? null,
        registrations: registrations.map((r) => ({
          ...r,
          stores: used.rows
            .filter((u) => u.id === r.id)
            .map((u) => nameOf(u.storeId as string)),
        })),
        names: entity
          ? (await this.records.nameChanges(client, {}))
              .filter((c) => c.legalEntityId === entity.id)
              .map(({ accountId: _accountId, ...change }) => ({
                ...change,
                accountName: auth.organisationName,
                gstins: registrations.map((r) => r.gstin),
              }))
          : [],
        posting: await this.records.posting(client, storeId),
        stateCode: await this.stores.stateCode(client, storeId),
        profiles: views,
        earliest: this.records.earliest(profiles),
      };
    });
  }

  addEntity(auth: AuthContext, legalName: string) {
    return this.run(auth, async (client) => {
      const { rows } = await client
        .query('INSERT INTO legal_entity (org_id) VALUES ($1) RETURNING id', [
          auth.orgId,
        ])
        .catch(
          refuse('legal_entity_one_active', () =>
            conflict(
              'ONE_ENTITY',
              'This account already has an active legal entity. Only one is allowed.',
            ),
          ),
        );
      const id = rows[0].id as string;
      await client.query(
        'INSERT INTO legal_entity_name (org_id, legal_entity_id, name) VALUES ($1, $2, $3)',
        [auth.orgId, id, legalName],
      );
      await this.log(
        client,
        auth,
        'Added the legal entity',
        'legal_entity',
        id,
        { legalName },
      );
      const [entity] = await this.records.entities(client, { id });
      return entity;
    });
  }

  addRegistration(auth: AuthContext, raw: string) {
    return this.run(auth, async (client) => {
      const entity = await this.entity(client);
      const gstin = raw.trim().toUpperCase();
      if (!GSTIN.test(gstin))
        throw onField(
          'gstin',
          'GSTIN is 15 characters, for example 27AAAAA0000A1Z5.',
        );
      const stateCode = stateOfGstin(gstin);
      if (!stateCode)
        throw onField('gstin', `${gstin.slice(0, 2)} is not a GST state code.`);
      if (entity.pan && panOfGstin(gstin) !== entity.pan) {
        throw onField(
          'gstin',
          `This GSTIN has another PAN than ${entity.legalName}, so it belongs to another legal entity.`,
        );
      }
      const { rows } = await client
        .query(
          `INSERT INTO gst_registration (org_id, legal_entity_id, gstin, state_code)
           VALUES ($1, $2, $3, $4) RETURNING id`,
          [auth.orgId, entity.id, gstin, stateCode],
        )
        .catch(
          refuse('gst_registration_in_use', () =>
            onField('gstin', 'This GSTIN is already in use.'),
          ),
        );
      await client.query(
        'UPDATE legal_entity SET pan = $2 WHERE id = $1 AND pan IS NULL',
        [entity.id, panOfGstin(gstin)],
      );
      const id = rows[0].id as string;
      await this.log(
        client,
        auth,
        `Added GST registration ${gstin}`,
        'gst_registration',
        id,
      );
      const [registration] = await this.records.registrations(client, { id });
      return registration;
    });
  }

  closeRegistration(auth: AuthContext, id: string, reason: string) {
    return this.run(auth, async (client) => {
      const { rowCount } = await client.query(
        `UPDATE gst_registration SET status = 'closed', closed_on = app_today(), close_reason = $2
         WHERE id = $1 AND status = 'active'`,
        [id, reason],
      );
      const [registration] = await this.records.registrations(client, { id });
      if (!registration) throw unknown('This GST registration');
      if (rowCount !== 1)
        throw conflict(
          'ALREADY_CLOSED',
          'This GST registration is already closed.',
        );
      await this.log(
        client,
        auth,
        `Closed GST registration ${registration.gstin}`,
        'gst_registration',
        id,
        { reason },
      );
      return registration;
    });
  }

  submit(auth: AuthContext, dto: SubmitTaxStatusDto) {
    const storeId = chosen(auth);
    return this.run(auth, async (client) => {
      const entity = await this.entity(client);
      const today = await this.records.today(client);
      await this.checkMapping(
        client,
        storeId,
        dto.status,
        dto.gstRegistrationId ?? null,
        entity.id,
        entity.pan,
      );
      const earliest = this.records.earliest(
        await this.records.profiles(client, storeId),
      );
      if (earliest && dto.from < earliest)
        throw onField(
          'from',
          `${earliest} or later, because an earlier status is in use.`,
        );
      if (dto.evidence.date > today)
        throw onField('date', 'The date cannot be in the future.');
      if (dto.status === 'registered') {
        if (dto.evidence.kind !== 'certificate')
          throw onField('kind', 'Add the GST registration certificate.');
        if (!dto.evidence.scan)
          throw onField('scan', 'Add the GST registration certificate.');
      } else if (!dto.adviser) {
        throw onField(
          'adviserName',
          'A CA or adviser must confirm that the store is not registered.',
        );
      }
      if (dto.adviser && dto.adviser.date > today)
        throw onField('adviserDate', 'The date cannot be in the future.');
      const { rows } = await client
        .query(
          `INSERT INTO store_tax_profile (org_id, store_id, legal_entity_id, status, gst_registration_id,
             from_date, evidence, adviser, note, submitted_by_name)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
          [
            auth.orgId,
            storeId,
            entity.id,
            dto.status,
            dto.status === 'registered' ? dto.gstRegistrationId : null,
            dto.from,
            JSON.stringify(dto.evidence),
            dto.adviser ? JSON.stringify(dto.adviser) : null,
            dto.note,
            auth.user.name,
          ],
        )
        .catch(
          refuse('store_tax_profile_one_waiting', () =>
            conflict(
              'ALREADY_WAITING',
              'A tax status of this store is already waiting for the check. Withdraw it first.',
            ),
          ),
        );
      const id = rows[0].id as string;
      await this.log(
        client,
        auth,
        `Sent the tax status for checking, from ${dto.from}`,
        'store_tax_profile',
        id,
        { status: dto.status },
      );
      return this.records.view(
        client,
        (await this.records.profile(client, id))!,
      );
    });
  }

  withdraw(auth: AuthContext, id: string): Promise<void> {
    const storeId = chosen(auth);
    return this.run(auth, async (client) => {
      const profile = await this.records.profile(client, id);
      if (!profile || profile.storeId !== storeId) throw unknown('This entry');
      if (profile.check || profile.withdrawn)
        throw conflict(
          'ALREADY_DECIDED',
          'This was already checked or withdrawn.',
        );
      await client.query(
        'UPDATE store_tax_profile SET withdrawn_at = now(), withdrawn_by_name = $2 WHERE id = $1',
        [id, auth.user.name],
      );
      await this.log(
        client,
        auth,
        'Withdrew the tax status',
        'store_tax_profile',
        id,
      );
    });
  }

  private async checkMapping(
    client: ClientBase,
    storeId: string,
    status: string,
    registrationId: string | null,
    entityId: string,
    pan: string,
  ): Promise<void> {
    if (status === 'unregistered') {
      if (registrationId)
        throw onField(
          'gstRegistrationId',
          'A store that is not registered has no GST registration.',
        );
      return;
    }
    const [registration] = registrationId
      ? await this.records.registrations(client, { id: registrationId })
      : [];
    if (registration?.legalEntityId !== entityId)
      throw onField(
        'gstRegistrationId',
        'Choose the GST registration of this store.',
      );
    if (registration.status !== 'active')
      throw onField('gstRegistrationId', 'This GST registration is closed.');
    if (
      registration.stateCode !== (await this.stores.stateCode(client, storeId))
    ) {
      throw onField(
        'gstRegistrationId',
        'This GST registration is for another state than the store.',
      );
    }
    if (panOfGstin(registration.gstin) !== pan)
      throw onField(
        'gstRegistrationId',
        'This GST registration has another PAN than the legal entity.',
      );
  }

  private async entity(client: ClientBase) {
    const [entity] = await this.records.entities(client, { active: true });
    if (!entity) throw conflict('NO_ENTITY', 'Add the legal entity first.');
    return entity;
  }

  private run<T>(
    auth: AuthContext,
    work: (client: ClientBase) => Promise<T>,
  ): Promise<T> {
    return this.database.withContext(dbContext(auth), work);
  }

  private log(
    client: ClientBase,
    auth: AuthContext,
    action: string,
    entityType: string,
    entityId: string,
    newValue?: object,
  ) {
    return this.audit.write(client, {
      orgId: auth.orgId,
      storeId: entityType === 'store_tax_profile' ? auth.storeId : null,
      userId: auth.user.id,
      eventType: 'tax',
      action,
      entityType,
      entityId,
      newValue,
    });
  }
}

function chosen(auth: AuthContext): string {
  if (!auth.storeId)
    throw conflict('STORE_NOT_CHOSEN', 'Choose a store first.');
  return auth.storeId;
}

/** Turns a broken unique index into the refusal it stands for. */
const refuse =
  (constraint: string, error: () => Error) =>
  (failure: unknown): never => {
    throw (failure as { constraint?: string }).constraint === constraint
      ? error()
      : failure;
  };
