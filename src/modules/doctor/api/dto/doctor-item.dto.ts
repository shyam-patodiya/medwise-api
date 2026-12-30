import { ApiProperty } from '@nestjs/swagger';
import { DoctorScheduleDto } from './set-doctor-schedule.dto.js';

export class DoctorItemDto {
  id!: string;
  name!: string;
  regNo!: string;
  speciality!: string;
  phone!: string;
  active!: boolean;
  /** By store id, only the stores of the person. */
  @ApiProperty({ type: 'object', additionalProperties: { type: 'object' } })
  schedules!: Record<string, DoctorScheduleDto>;
}

export class DoctorsListResultDto {
  items!: DoctorItemDto[];
  total!: number;
}
