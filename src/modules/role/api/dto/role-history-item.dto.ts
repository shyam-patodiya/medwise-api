import { ApiProperty } from '@nestjs/swagger';

export class RoleRightsDto {
  @ApiProperty({
    type: 'object',
    additionalProperties: { type: 'array', items: { type: 'string' } },
    example: { billing: ['view', 'create'] },
  })
  rights!: Record<string, string[]>;
}

export class RoleHistoryItemDto {
  id!: number;
  createdAt!: Date;
  action!: string;
  userId!: string | null;
  userName!: string | null;
  entityId!: string | null;
  roleName!: string | null;
  reason!: string | null;
  before!: RoleRightsDto | null;
  after!: RoleRightsDto | null;
  @ApiProperty({ type: 'object', additionalProperties: true, nullable: true })
  oldValue!: Record<string, unknown> | null;
  @ApiProperty({ type: 'object', additionalProperties: true, nullable: true })
  newValue!: Record<string, unknown> | null;
}
