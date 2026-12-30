import { IsIn } from 'class-validator';
import { ListQueryDto } from '../../../../common/dto/list-query.dto.js';
import { Optional } from '../../../../common/dto/text.js';

export class ListTaxChecksDto extends ListQueryDto {
  @Optional()
  @IsIn(['waiting', 'checked'])
  state?: 'waiting' | 'checked';
}
