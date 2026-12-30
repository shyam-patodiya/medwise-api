import { Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsInt,
  IsObject,
  Matches,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export class DoctorScheduleDto {
  /** 0 is Sunday. */
  @IsArray()
  @ArrayNotEmpty({ message: 'Choose at least one day.' })
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(6, { each: true })
  days!: number[];

  @Matches(TIME, { message: 'Enter the time as HH:MM.' })
  from!: string;

  @Matches(TIME, { message: 'Enter the time as HH:MM.' })
  to!: string;

  @IsInt()
  @Min(20, { message: 'A slot is 20 to 30 minutes.' })
  @Max(30, { message: 'A slot is 20 to 30 minutes.' })
  slotMin!: number;
}

export class SetDoctorScheduleDto {
  /** null removes the doctor from the store of the session. */
  @ValidateIf((_dto, value) => value !== null)
  @IsObject()
  @ValidateNested()
  @Type(() => DoctorScheduleDto)
  schedule!: DoctorScheduleDto | null;
}
