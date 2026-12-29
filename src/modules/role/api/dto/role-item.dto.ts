import { ApiProperty } from '@nestjs/swagger';

export class RoleItemDto {
  id!: string;
  name!: string;
  template!: 'owner' | 'admin' | 'pharmacist' | 'custom';
  isSystem!: boolean;
  isActive!: boolean;
  changeReason!: string | null;
  rowVersion!: number;
  userCount!: number;
}

export class RoleDetailDto extends RoleItemDto {
  @ApiProperty({
    type: 'object',
    additionalProperties: { type: 'array', items: { type: 'string' } },
    example: { billing: ['view', 'create'] },
  })
  rights!: Record<string, string[]>;
}
