import { Injectable } from '@nestjs/common';
import type { ClientBase } from 'pg';
import type { ListQueryDto } from '../../../common/dto/list-query.dto.js';
import { ApiException } from '../../../common/errors/api-error.exception.js';
import { duplicateAs, notFound } from '../../../common/errors/record-errors.js';
import { DatabaseService } from '../../../database/database.service.js';
import { likeText, paged } from '../../../database/paged.js';
import { AuditService } from '../../audit/application/audit.service.js';
import {
  dbContext,
  type AuthContext,
} from '../../auth/application/auth-context.js';
import type { CreateDoctorDto } from '../api/dto/create-doctor.dto.js';
import type { DoctorItemDto } from '../api/dto/doctor-item.dto.js';
import type { DoctorScheduleDto } from '../api/dto/set-doctor-schedule.dto.js';

const SELECT = `SELECT id, name, registration_no AS "regNo", coalesce(speciality, '') AS speciality,
  coalesce(phone, '') AS phone, is_active AS active
  FROM doctor`;

type DoctorRow = Omit<DoctorItemDto, 'schedules'>;

const regNoTaken = duplicateAs(
  'regNo',
  'Another doctor already has this registration number.',
);

const values = (dto: CreateDoctorDto) => [
  dto.name,
  dto.regNo,
  dto.speciality ?? null,
  dto.phone ?? null,
  dto.active,
];

const minutes = (time: string) =>
  Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

@Injectable()
export class DoctorsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  list(auth: AuthContext, query: ListQueryDto) {
    return this.database.withContext(dbContext(auth), async (client) => {
      const page = await paged<DoctorRow>(
        client,
        `${SELECT} WHERE ($1::boolean OR is_active)
           AND (name ILIKE $2 OR registration_no ILIKE $2 OR speciality ILIKE $2)`,
        [query.includeInactive ?? false, `%${likeText(query.search ?? '')}%`],
        query,
        { name: 'name', speciality: 'speciality' },
      );
      return { ...page, items: await this.withSchedules(client, page.items) };
    });
  }

  create(auth: AuthContext, dto: CreateDoctorDto) {
    return this.database.withContext(dbContext(auth), async (client) => {
      const { rows } = await client
        .query(
          `INSERT INTO doctor (name, registration_no, speciality, phone, is_active, org_id)
           VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
          [...values(dto), auth.orgId],
        )
        .catch(regNoTaken);
      const after = await this.read(client, rows[0].id as string);
      await this.log(
        client,
        auth,
        `Added doctor ${after.name}`,
        after.id,
        undefined,
        after,
      );
      return after;
    });
  }

  update(auth: AuthContext, id: string, dto: CreateDoctorDto) {
    return this.database.withContext(dbContext(auth), async (client) => {
      const before = await this.read(client, id);
      await client
        .query(
          `UPDATE doctor SET name = $1, registration_no = $2, speciality = $3, phone = $4, is_active = $5
           WHERE id = $6`,
          [...values(dto), id],
        )
        .catch(regNoTaken);
      const after = await this.read(client, id);
      await this.log(
        client,
        auth,
        `Changed doctor ${after.name}`,
        id,
        before,
        after,
      );
      return after;
    });
  }

  setActive(auth: AuthContext, id: string, active: boolean) {
    return this.database.withContext(dbContext(auth), async (client) => {
      const before = await this.read(client, id);
      await client.query('UPDATE doctor SET is_active = $2 WHERE id = $1', [
        id,
        active,
      ]);
      const after = await this.read(client, id);
      const action = `${active ? 'Turned on' : 'Deactivated'} doctor ${after.name}`;
      await this.log(client, auth, action, id, before, after);
      return after;
    });
  }

  /** Working days and slots in the store of the session (OPD-01). */
  setSchedule(
    auth: AuthContext,
    id: string,
    schedule: DoctorScheduleDto | null,
  ) {
    if (!auth.rights.users?.includes('view')) {
      throw new ApiException(
        403,
        'NO_PERMISSION',
        'You do not have permission to do this.',
      );
    }
    if (
      schedule &&
      minutes(schedule.to) - minutes(schedule.from) < schedule.slotMin
    ) {
      throw new ApiException(
        400,
        'VALIDATION',
        'The end must leave room for at least one slot.',
        'schedule.to',
      );
    }
    return this.database.withContext(dbContext(auth), async (client) => {
      const before = await this.read(client, id);
      if (schedule) {
        await client.query(
          `INSERT INTO doctor_schedule (org_id, store_id, doctor_id, work_days, slot_from, slot_to, slot_minutes)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (store_id, doctor_id) DO UPDATE SET work_days = EXCLUDED.work_days,
             slot_from = EXCLUDED.slot_from, slot_to = EXCLUDED.slot_to,
             slot_minutes = EXCLUDED.slot_minutes, is_active = true`,
          [
            auth.orgId,
            auth.storeId,
            id,
            schedule.days,
            schedule.from,
            schedule.to,
            schedule.slotMin,
          ],
        );
      } else {
        await client.query(
          'UPDATE doctor_schedule SET is_active = false WHERE store_id = $1 AND doctor_id = $2',
          [auth.storeId, id],
        );
      }
      const after = await this.read(client, id);
      await this.log(
        client,
        auth,
        `Changed times of doctor ${after.name}`,
        id,
        before,
        after,
        'opd',
      );
      return after;
    });
  }

  private async read(client: ClientBase, id: string): Promise<DoctorItemDto> {
    const { rows } = await client.query(`${SELECT} WHERE id = $1`, [id]);
    if (!rows[0]) throw notFound('This doctor');
    return (await this.withSchedules(client, rows as DoctorRow[]))[0];
  }

  /** Row-level security keeps this to the stores of the person. */
  private async withSchedules(
    client: ClientBase,
    doctors: DoctorRow[],
  ): Promise<DoctorItemDto[]> {
    const { rows } = await client.query(
      `SELECT doctor_id, store_id, work_days, to_char(slot_from, 'HH24:MI') AS "from",
              to_char(slot_to, 'HH24:MI') AS "to", slot_minutes
       FROM doctor_schedule WHERE is_active AND doctor_id = ANY ($1::uuid[])`,
      [doctors.map((d) => d.id)],
    );
    return doctors.map((doctor) => ({
      ...doctor,
      schedules: Object.fromEntries(
        rows
          .filter((r) => r.doctor_id === doctor.id)
          .map((r) => [
            r.store_id,
            {
              days: r.work_days,
              from: r.from,
              to: r.to,
              slotMin: r.slot_minutes,
            },
          ]),
      ),
    }));
  }

  private log(
    client: ClientBase,
    auth: AuthContext,
    action: string,
    id: string,
    oldValue: object | undefined,
    newValue: object,
    eventType: 'master' | 'opd' = 'master',
  ) {
    return this.audit.write(client, {
      orgId: auth.orgId,
      storeId: eventType === 'opd' ? auth.storeId : null,
      userId: auth.user.id,
      eventType,
      action,
      entityType: 'doctor',
      entityId: id,
      oldValue,
      newValue,
    });
  }
}
