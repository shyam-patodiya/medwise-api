import { Injectable } from '@nestjs/common';
import type { ClientBase } from 'pg';
import { addDays } from './tax-values.js';

export interface Entity {
  id: string;
  accountId: string;
  pan: string;
  names: { name: string; from: string }[];
  status: 'active' | 'closed';
  legalName: string;
}

export interface Registration {
  id: string;
  legalEntityId: string;
  gstin: string;
  tradeName: string;
  stateCode: string;
  status: 'active' | 'closed';
  closedOn: string;
  closeReason: string;
}

export interface Step {
  at: Date;
  byName: string;
}

export interface Profile {
  id: string;
  accountId: string;
  storeId: string;
  legalEntityId: string;
  status: 'registered' | 'unregistered';
  gstRegistrationId: string | null;
  from: string;
  to: string;
  evidence: object;
  adviser: object | null;
  note: string;
  submitted: Step;
  check:
    (Step & { ok: boolean; note: string; verification: object | null }) | null;
  withdrawn: Step | null;
}

const PROFILE = `SELECT id, org_id AS "accountId", store_id AS "storeId", legal_entity_id AS "legalEntityId",
  status, gst_registration_id AS "gstRegistrationId", from_date AS "from", coalesce(to_date::text, '') AS "to",
  evidence, adviser, note,
  json_build_object('at', submitted_at, 'byName', submitted_by_name) AS submitted,
  CASE WHEN check_ok IS NOT NULL THEN json_build_object('at', checked_at, 'byName', checked_by_name,
       'ok', check_ok, 'note', check_note, 'verification', verification) END AS check,
  CASE WHEN withdrawn_at IS NOT NULL THEN json_build_object('at', withdrawn_at, 'byName', withdrawn_by_name) END AS withdrawn
  FROM store_tax_profile`;

/** Reading the tax records, and what follows from them. Shared by the Owner and the console. */
@Injectable()
export class TaxRecordsService {
  async today(client: ClientBase): Promise<string> {
    const { rows } = await client.query('SELECT app_today() AS today');
    return rows[0].today as string;
  }

  async entities(
    client: ClientBase,
    where: { id?: string; active?: boolean },
  ): Promise<Entity[]> {
    const today = await this.today(client);
    const { rows } = await client.query(
      `SELECT e.id, e.org_id AS "accountId", coalesce(e.pan, '') AS pan, e.status,
              json_agg(json_build_object('name', n.name, 'from', coalesce(n.used_from::text, ''))
                       ORDER BY n.used_from NULLS FIRST, n.id) AS names
       FROM legal_entity e JOIN legal_entity_name n ON n.legal_entity_id = e.id
       WHERE ($1::uuid IS NULL OR e.id = $1) AND (NOT $2 OR e.status = 'active')
       GROUP BY e.id`,
      [where.id ?? null, !!where.active],
    );
    return (rows as Omit<Entity, 'legalName'>[]).map((e) => ({
      ...e,
      legalName: e.names.filter((n) => n.from <= today).at(-1)!.name,
    }));
  }

  async registrations(
    client: ClientBase,
    where: { id?: string; entityId?: string },
  ): Promise<Registration[]> {
    const { rows } = await client.query(
      `SELECT id, legal_entity_id AS "legalEntityId", gstin, trade_name AS "tradeName", state_code AS "stateCode",
              status, coalesce(closed_on::text, '') AS "closedOn", coalesce(close_reason, '') AS "closeReason"
       FROM gst_registration
       WHERE ($1::uuid IS NULL OR id = $1) AND ($2::uuid IS NULL OR legal_entity_id = $2)
       ORDER BY created_at, id`,
      [where.id ?? null, where.entityId ?? null],
    );
    return rows as Registration[];
  }

  /** Newest first. */
  async profiles(client: ClientBase, storeId: string): Promise<Profile[]> {
    const { rows } = await client.query(
      `${PROFILE} WHERE store_id = $1 ORDER BY submitted_at DESC, id DESC`,
      [storeId],
    );
    return rows as Profile[];
  }

  async profile(client: ClientBase, id: string): Promise<Profile | undefined> {
    const { rows } = await client.query(`${PROFILE} WHERE id = $1 FOR UPDATE`, [
      id,
    ]);
    return rows[0] as Profile | undefined;
  }

  /** Changes of the legal name, newest first. Limited by row-level security to the accounts the caller may see. */
  async nameChanges(
    client: ClientBase,
    where: { id?: string; waiting?: boolean },
  ) {
    const { rows } = await client.query(
      `SELECT id, org_id AS "accountId", legal_entity_id AS "legalEntityId", from_name AS "from", to_name AS "to",
         effective_from AS "effectiveFrom", evidence, note, coalesce(used_from::text, '') AS "usedFrom",
         json_build_object('at', submitted_at, 'byName', submitted_by_name) AS submitted,
         CASE WHEN check_ok IS NOT NULL THEN json_build_object('at', checked_at, 'byName', checked_by_name,
              'ok', check_ok, 'note', check_note, 'verification', verification) END AS check,
         CASE WHEN withdrawn_at IS NOT NULL THEN json_build_object('at', withdrawn_at, 'byName', withdrawn_by_name) END AS withdrawn,
         CASE WHEN withdrawn_at IS NOT NULL THEN 'withdrawn' WHEN check_ok IS NULL THEN 'waiting'
              WHEN check_ok THEN 'done' ELSE 'returned' END AS state
       FROM legal_name_change
       WHERE ($1::uuid IS NULL OR id = $1) AND (NOT $2 OR (check_ok IS NULL AND withdrawn_at IS NULL))
       ORDER BY submitted_at DESC, id DESC`,
      [where.id ?? null, !!where.waiting],
    );
    return rows as {
      id: string;
      accountId: string;
      legalEntityId: string;
      from: string;
      to: string;
      effectiveFrom: string;
      evidence: object;
      note: string;
      usedFrom: string;
      submitted: Step;
      check:
        | (Step & { ok: boolean; note: string; verification: object | null })
        | null;
      withdrawn: Step | null;
      state: string;
    }[];
  }

  /** The SELECT of a profile list, for the console. */
  readonly select = PROFILE;

  /** The earliest day a new status can start: after the start of the period before it. */
  earliest(profiles: Profile[]): string {
    const last = profiles
      .filter((p) => p.check?.ok)
      .map((p) => p.from)
      .sort()
      .at(-1);
    return last ? addDays(last, 1) : '';
  }

  async view(client: ClientBase, profile: Profile) {
    const today = await this.today(client);
    const [entity] = await this.entities(client, { id: profile.legalEntityId });
    const [registration] = profile.gstRegistrationId
      ? await this.registrations(client, { id: profile.gstRegistrationId })
      : [];
    const state = profile.withdrawn
      ? 'withdrawn'
      : !profile.check
        ? 'waiting'
        : !profile.check.ok
          ? 'returned'
          : profile.from > today
            ? 'later'
            : profile.to && profile.to < today
              ? 'ended'
              : 'current';
    const { accountId: _accountId, ...shown } = profile;
    return {
      ...shown,
      configurationId: null,
      state,
      gstin: registration?.gstin ?? '',
      legalName: entity.legalName,
    };
  }

  /** Whether bills and money entries can be saved at a store today (BR-36). */
  async posting(client: ClientBase, storeId: string) {
    const today = await this.today(client);
    const all = await this.profiles(client, storeId);
    const verified = all.filter((p) => p.check?.ok);
    const current = verified.find(
      (p) => p.from <= today && (!p.to || p.to >= today),
    );
    if (!current) {
      const no = (block: string, reason: string) => ({
        ok: false,
        status: 'pending',
        block,
        reason,
        gstin: '',
        legalName: '',
      });
      const last = all.find((p) => !p.withdrawn);
      const later = verified.find((p) => p.from > today);
      if (last && !last.check)
        return no(
          'waiting',
          'The tax status was sent and is waiting for Logicwise to check that the evidence is complete.',
        );
      if (later) return no('later', `The tax status starts on ${later.from}.`);
      if (last?.check && !last.check.ok)
        return no(
          'returned',
          `The tax status was sent back: ${last.check.note}`,
        );
      return no(
        'missing',
        'No tax status is recorded. An empty GSTIN does not mean that the store is not registered.',
      );
    }
    const view = await this.view(client, current);
    const [entity] = await this.entities(client, { id: current.legalEntityId });
    const [registration] = current.gstRegistrationId
      ? await this.registrations(client, { id: current.gstRegistrationId })
      : [];
    const base = {
      status: current.status,
      gstin: view.gstin,
      legalName: view.legalName,
    };
    const no = (block: string, reason: string) => ({
      ...base,
      ok: false,
      block,
      reason,
    });
    if (entity.status !== 'active')
      return no('entity', 'The legal entity of this store is closed.');
    if (current.status === 'registered' && registration?.status !== 'active') {
      return no(
        'registration',
        `GST registration ${view.gstin} is closed. Send the new tax status.`,
      );
    }
    // No adviser-approved tax configuration exists yet (Q-56).
    if (current.status === 'unregistered') {
      return no(
        'configuration',
        'This store is recorded as not registered. It can post only under a tax configuration that an adviser has approved, and none exists yet.',
      );
    }
    return { ...base, ok: true, block: null, reason: '' };
  }
}
