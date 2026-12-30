import { IsBoolean, IsNotEmpty, IsOptional, MaxLength } from 'class-validator';
import { Trim, TrimToNull } from '../../../../common/dto/text.js';

export class CreateDoctorDto {
  @Trim()
  @IsNotEmpty({ message: 'Enter the name of the doctor.' })
  @MaxLength(100)
  name!: string;

  @Trim()
  @IsNotEmpty({ message: 'Enter the registration number.' })
  @MaxLength(40)
  regNo!: string;

  @IsOptional()
  @TrimToNull()
  @MaxLength(60)
  speciality?: string | null;

  @IsOptional()
  @TrimToNull()
  @MaxLength(20)
  phone?: string | null;

  @IsBoolean()
  active!: boolean;
}
