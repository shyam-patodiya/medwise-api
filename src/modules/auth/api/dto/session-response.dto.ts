import { ApiProperty } from '@nestjs/swagger';

export class SessionUserDto {
  id!: string;
  name!: string;
  mobile!: string;
  isPlatform!: boolean;
  /** Sent as true when a pharmacist must set a PIN first (POST /auth/pin). Left out otherwise. */
  mustSetPin?: boolean;
}

export class SessionStoreDto {
  id!: string;
  name!: string;
  code!: string;
  city!: string;
  roleName!: string;
}

export class SessionSettingsDto {
  pinLength!: number;
  idleTimeoutSec!: number;
}

export class SessionResponseDto {
  user!: SessionUserDto;
  organisationName!: string;
  storeId!: string | null;
  stores!: SessionStoreDto[];
  isOwner!: boolean;
  @ApiProperty({
    type: 'object',
    additionalProperties: { type: 'array', items: { type: 'string' } },
    example: { billing: ['view', 'create'] },
  })
  rights!: Record<string, string[]>;
  @ApiProperty({ type: 'object', additionalProperties: { type: 'string' } })
  labels!: Record<string, string>;
  /** Of the chosen store. Left out until a store is chosen. */
  settings?: SessionSettingsDto;
  locked!: boolean;
}

export class SignedInResponseDto extends SessionResponseDto {
  token!: string;
}
