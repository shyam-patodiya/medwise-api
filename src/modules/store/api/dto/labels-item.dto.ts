import { ApiProperty } from '@nestjs/swagger';

export class LabelsItemDto {
  @ApiProperty({ type: 'object', additionalProperties: { type: 'string' } })
  labels!: Record<string, string>;
}
