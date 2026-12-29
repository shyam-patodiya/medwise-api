import { IsObject } from 'class-validator';

export class UpdateLabelsDto {
  /** Word key to the owner's own word. An empty word means the default. */
  @IsObject()
  labels!: Record<string, unknown>;
}
