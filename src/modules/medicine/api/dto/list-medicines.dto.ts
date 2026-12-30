import { IsIn } from 'class-validator';
import { ListQueryDto } from '../../../../common/dto/list-query.dto.js';
import { Optional } from '../../../../common/dto/text.js';
import { ITEM_TYPES, SCHEDULES } from './create-medicine.dto.js';

export class ListMedicinesDto extends ListQueryDto {
  @Optional()
  @IsIn(SCHEDULES)
  schedule?: (typeof SCHEDULES)[number];

  @Optional()
  @IsIn(ITEM_TYPES)
  type?: (typeof ITEM_TYPES)[number];
}
