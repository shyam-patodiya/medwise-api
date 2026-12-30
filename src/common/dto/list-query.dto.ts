import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Optional, Trim } from './text.js';

/** A query string carries text, so "true" and "false" become booleans. */
export const ToBoolean = () =>
  Transform(({ value }: { value: unknown }) =>
    value === 'true' ? true : value === 'false' ? false : value,
  );

/** The query every paged list takes. */
export class ListQueryDto {
  @Optional()
  @Trim()
  @IsString()
  @MaxLength(100)
  search?: string;

  @Optional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @Optional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;

  @Optional()
  @IsString()
  @MaxLength(30)
  sortKey?: string;

  @Optional()
  @IsIn(['asc', 'desc'])
  sortDirection?: 'asc' | 'desc';

  @Optional()
  @ToBoolean()
  @IsBoolean()
  includeInactive?: boolean;
}
