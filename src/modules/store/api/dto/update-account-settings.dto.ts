import { IsBoolean } from 'class-validator';
import { Optional } from '../../../../common/dto/text.js';

export class UpdateAccountSettingsDto {
  @Optional()
  @IsBoolean()
  returnsEnabled?: boolean;

  @Optional()
  @IsBoolean()
  looseSaleDefault?: boolean;
}
