import { Injectable } from '@nestjs/common';
import type { ClientBase } from 'pg';
import { ApiException } from '../../../common/errors/api-error.exception.js';
import { duplicateAs, notFound } from '../../../common/errors/record-errors.js';
import { DatabaseService } from '../../../database/database.service.js';
import { likeText, paged } from '../../../database/paged.js';
import { AuditService } from '../../audit/application/audit.service.js';
import {
  dbContext,
  type AuthContext,
} from '../../auth/application/auth-context.js';
import { UserDirectoryService } from '../../user-lookup/application/user-directory.service.js';
import type { CreatePatientDto } from '../api/dto/create-patient.dto.js';
import type { ListPatientsDto } from '../api/dto/list-patients.dto.js';
import type { PatientItemDto } from '../api/dto/patient-item.dto.js';

const SELECT = `SELECT id, phone, coalesce(name, '') AS name, coalesce(address, '') AS address,
  date_of_birth AS dob, age_years, age_on, consent_at, consent_by,
  CASE WHEN age_years IS NULL THEN NULL
       ELSE age_years + date_part('year', age(app_today(), age_on))::int END AS age_now
  FROM customer`;

interface PatientRow {
  id: string;
  phone: string;
  name: string;
  address: string;
  dob: string | null;
  age_years: number | null;
  age_on: string | null;
  age_now: number | null;
  consent_at: Date | null;
  consent_by: string | null;
}

const phoneTaken = duplicateAs('phone', 'This patient is already registered.');

@Injectable()
export class PatientsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly users: UserDirectoryService,
    private readonly audit: AuditService,
  ) {}

  list(auth: AuthContext, query: ListPatientsDto) {
    return this.database.withContext(dbContext(auth), async (client) => {
      // No bill exists yet, so no patient owes anything.
      if (query.withDues) return { items: [], total: 0 };
      const text = likeText(query.search ?? '');
      const page = await paged<PatientRow>(
        client,
        `${SELECT} WHERE is_active AND ($1 = '' OR name ILIKE '%' || $1 || '%' OR phone LIKE $1 || '%')`,
        [text],
        query,
        { name: 'name' },
      );
      return { ...page, items: await this.items(client, page.items) };
    });
  }

  /** Opening one record is logged, because it shows personal data. */
  get(auth: AuthContext, id: string) {
    return this.database.withContext(dbContext(auth), async (client) => {
      const patient = await this.read(client, id);
      await this.log(client, auth, 'Opened patient record', id);
      return (await this.items(client, [patient]))[0];
    });
  }

  create(auth: AuthContext, dto: CreatePatientDto) {
    return this.database.withContext(dbContext(auth), async (client) => {
      const values = this.values(auth, dto);
      const { rows } = await client
        .query(
          `INSERT INTO customer (phone, name, address, date_of_birth, age_years, age_on, consent_at, consent_by, org_id)
           VALUES ($1, $2, $3, $4, $5, CASE WHEN $5::int IS NULL THEN NULL ELSE app_today() END,
                   CASE WHEN $6::uuid IS NULL THEN NULL ELSE now() END, $6, $7)
           RETURNING id`,
          [...values, auth.orgId],
        )
        .catch(phoneTaken);
      const id = rows[0].id as string;
      await this.log(client, auth, 'Added patient', id);
      return (await this.items(client, [await this.read(client, id)]))[0];
    });
  }

  update(auth: AuthContext, id: string, dto: CreatePatientDto) {
    return this.database.withContext(dbContext(auth), async (client) => {
      const before = await this.read(client, id);
      const values = this.values(auth, dto, before);
      // An age that was not changed keeps the day it was recorded.
      const sameAge = dto.age != null && dto.age === before.age_now;
      if (sameAge) values[4] = before.age_years;
      await client
        .query(
          `UPDATE customer SET phone = $1, name = $2, address = $3, date_of_birth = $4, age_years = $5,
             age_on = CASE WHEN $5::int IS NULL THEN NULL WHEN $7::boolean THEN age_on ELSE app_today() END,
             consent_at = coalesce(consent_at, CASE WHEN $6::uuid IS NULL THEN NULL ELSE now() END),
             consent_by = coalesce(consent_by, $6)
           WHERE id = $8`,
          [...values, sameAge, id],
        )
        .catch(phoneTaken);
      await this.log(client, auth, 'Changed patient', id);
      return (await this.items(client, [await this.read(client, id)]))[0];
    });
  }

  /** phone, name, address, date of birth, age, and who records consent now. */
  private values(
    auth: AuthContext,
    dto: CreatePatientDto,
    before?: PatientRow,
  ): unknown[] {
    const age = dto.dob ? null : (dto.age ?? null);
    const personal = dto.name || dto.address || dto.dob || age !== null;
    if (personal && !before?.consent_at && !dto.consentGiven) {
      throw new ApiException(
        400,
        'VALIDATION',
        "Record the patient's consent before saving anything beyond the phone number.",
        'consentGiven',
      );
    }
    const consentBy =
      dto.consentGiven && !before?.consent_at ? auth.user.id : null;
    return [
      dto.phone,
      dto.name ?? null,
      dto.address ?? null,
      dto.dob ?? null,
      age,
      consentBy,
    ];
  }

  private async read(client: ClientBase, id: string): Promise<PatientRow> {
    const { rows } = await client.query(
      `${SELECT} WHERE id = $1 AND is_active`,
      [id],
    );
    if (!rows[0]) throw notFound('This patient');
    return rows[0] as PatientRow;
  }

  private async items(
    client: ClientBase,
    rows: PatientRow[],
  ): Promise<PatientItemDto[]> {
    const names = await this.users.namesOf(
      client,
      rows.flatMap((r) => r.consent_by ?? []),
    );
    return rows.map((r) => ({
      id: r.id,
      phone: r.phone,
      name: r.name,
      address: r.address,
      dob: r.dob ?? '',
      age: r.age_years === null ? null : { years: r.age_years, on: r.age_on! },
      consent: r.consent_at
        ? { at: r.consent_at, byName: names.get(r.consent_by!) ?? '' }
        : null,
      dues: 0,
      storeCredit: 0,
      creditHere: 0,
    }));
  }

  /** The log names the record, never the personal data in it. */
  private log(
    client: ClientBase,
    auth: AuthContext,
    action: string,
    id: string,
  ) {
    return this.audit.write(client, {
      orgId: auth.orgId,
      storeId: auth.storeId,
      userId: auth.user.id,
      eventType: 'customer',
      action,
      entityType: 'customer',
      entityId: id,
    });
  }
}
