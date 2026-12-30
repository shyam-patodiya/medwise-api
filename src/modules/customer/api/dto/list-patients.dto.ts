import { IsBoolean } from 'class-validator';
import {
  ListQueryDto,
  ToBoolean,
} from '../../../../common/dto/list-query.dto.js';
import { Optional } from '../../../../common/dto/text.js';

export class ListPatientsDto extends ListQueryDto {
  @Optional()
  @ToBoolean()
  @IsBoolean()
  withDues?: boolean;
}
