import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../../database/database.service.js';
import { likeText, paged } from '../../../database/paged.js';
import { AuditService } from '../../audit/application/audit.service.js';
import type { AuthContext } from '../../auth/application/auth-context.js';
import { StoreAccessService } from '../../store/application/store-access.service.js';
import type { ListTaxChecksDto } from '../api/dto/list-tax-checks.dto.js';
import type { TaxDecisionDto } from '../api/dto/tax-inputs.dto.js';
import { conflict, onField, unknown } from './tax-errors.js';
import { type Profile, TaxRecordsService } from './tax-records.service.js';
import { addDays, sameName } from './tax-values.js';

/** Logicwise's check that the evidence is complete. It is not a statement about the legal status. */
@Injectable()
export class TaxChecksService {
  constructor(
    private readonly database: DatabaseService,
    private readonly records: TaxRecordsService,
    private readonly stores: StoreAccessService,
    private readonly audit: AuditService,
  ) {}

  list(query: ListTaxChecksDto) {
    return this.database.withPlatform(async (client) => {
      const { items, total } = await paged<Profile>(
        client,
        `SELECT * FROM (${this.records.select}) p
         WHERE ($1::text IS NULL OR ($1 = 'waiting' AND p.check IS NULL AND p.withdrawn IS NULL)
                OR ($1 = 'checked' AND p.check IS NOT NULL))
           AND ($1::text IS NOT NULL OR p.withdrawn IS NULL)
           AND ($2 = '' OR p."storeId" = ANY ($3::uuid[]))`,
        [
          query.state ?? null,
          likeText(query.search ?? ''),
          await this.stores.idsNamed(client, query.search ?? ''),
        ],
        query,
        { sent: `p.submitted->>'at'` },
      );
      const names = await this.stores.namesOf(
        client,
        items.map((p) => p.storeId),
      );
      const rows = [];
      for (const profile of items) {
        const store = names.get(profile.storeId)!;
        rows.push({
          ...(await this.records.view(client, profile)),
          accountId: profile.accountId,
          accountName: store.accountName,
          storeName: store.name,
          stateCode: store.stateCode,
        });
      }
      return { items: rows, total };
    });
  }

  decide(
    auth: AuthContext,
    id: string,
    dto: TaxDecisionDto,
    ipAddress?: string,
  ) {
    return this.database.withPlatform(async (client) => {
      const profile = await this.records.profile(client, id);
      if (!profile) throw unknown('This entry');
      if (profile.check || profile.withdrawn)
        throw conflict(
          'ALREADY_DECIDED',
          'This was already checked or withdrawn.',
        );
      let found: TaxDecisionDto['verification'] = null;
      let from = profile.from;
      if (!dto.ok) {
        if (!dto.note) throw onField('note', 'Say what is missing.');
      } else {
        if (!dto.complete)
          throw onField('complete', 'Confirm that the evidence is complete.');
        if (profile.status === 'registered')
          found = await this.verify(client, profile, dto);
        // The new period starts after the one before it, which ends the day before.
        const others = await this.records.profiles(client, profile.storeId);
        const earliest = this.records.earliest(others);
        if (earliest && from < earliest) from = earliest;
        await client.query(
          `UPDATE store_tax_profile SET to_date = $2
           WHERE store_id = $1 AND check_ok AND from_date < $3::date AND (to_date IS NULL OR to_date >= $3::date)`,
          [profile.storeId, addDays(from, -1), from],
        );
      }
      await client.query(
        `UPDATE store_tax_profile SET from_date = $2, checked_at = now(), checked_by_name = $3,
           check_ok = $4, check_note = $5, verification = $6
         WHERE id = $1`,
        [
          id,
          from,
          auth.user.name,
          dto.ok,
          dto.note,
          found ? JSON.stringify(found) : null,
        ],
      );
      await this.audit.write(client, {
        orgId: profile.accountId,
        storeId: profile.storeId,
        userId: auth.user.id,
        eventType: 'tax',
        action: dto.ok
          ? `Tax evidence complete, status in use from ${from}`
          : 'Sent the tax status back',
        entityType: 'store_tax_profile',
        entityId: id,
        newValue: { ok: dto.ok, note: dto.note },
        ipAddress,
      });
      return this.records.view(
        client,
        (await this.records.profile(client, id))!,
      );
    });
  }

  /** What was found at the official source must agree with what was sent. */
  private async verify(
    client: Parameters<TaxRecordsService['today']>[0],
    profile: Profile,
    dto: TaxDecisionDto,
  ) {
    const found = dto.verification;
    if (!found)
      throw onField('source', 'Look the GSTIN up and record what you found.');
    if (found.source === 'other' && !found.sourceName)
      throw onField('sourceName', 'Name the approved source.');
    if (found.checkedOn > (await this.records.today(client)))
      throw onField('checkedOn', 'The date cannot be in the future.');
    // A suspended or cancelled registration needs a CA's position, which is not settled yet (Q-56).
    if (found.state === 'suspended' || found.state === 'cancelled') {
      throw onField(
        'foundState',
        `A registration shown as ${found.state} cannot be put in use. Send it back.`,
      );
    }
    const [registration] = await this.records.registrations(client, {
      id: profile.gstRegistrationId!,
    });
    const [entity] = await this.records.entities(client, {
      id: profile.legalEntityId,
    });
    if (registration.status !== 'active')
      throw onField('gstRegistrationId', 'This GST registration is closed.');
    if (found.stateCode !== registration.stateCode)
      throw onField(
        'foundStateCode',
        'The official source shows another state than the GSTIN. Send it back.',
      );
    if (found.effectiveFrom > profile.from)
      throw onField(
        'foundFrom',
        `The registration starts after ${profile.from}. Send it back.`,
      );
    if (!profile.adviser && found.state === 'other')
      throw onField(
        'foundState',
        'The status is not clear. Send it back and ask for a confirmation from a CA or adviser.',
      );
    if (!profile.adviser && !sameName(found.legalName, entity.legalName)) {
      throw onField(
        'foundName',
        'The legal name differs. Send it back and ask for a confirmation from a CA or adviser.',
      );
    }
    await client.query(
      'UPDATE gst_registration SET trade_name = $2 WHERE id = $1',
      [registration.id, found.tradeName],
    );
    return found;
  }
}
