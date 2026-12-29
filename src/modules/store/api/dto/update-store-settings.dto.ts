import { IsBoolean, IsIn, IsInt, IsNumber, Max, Min } from 'class-validator';
import { Optional } from '../../../../common/dto/text.js';

export class UpdateStoreSettingsDto {
  @Optional()
  @IsInt()
  @Min(1)
  @Max(365)
  expiryWarningDays?: number;

  @Optional()
  @IsInt()
  @Min(5)
  @Max(240)
  sessionTimeoutMin?: number;

  @Optional()
  @IsInt()
  @Min(4)
  @Max(6)
  pinLength?: number;

  @Optional()
  @IsInt()
  @Min(1)
  @Max(20)
  h1RetentionYears?: number;

  @Optional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  discountLimitPct?: number;

  @Optional()
  @IsBoolean()
  negativeStockAllowed?: boolean;

  @Optional()
  @IsIn(['thermal', 'a4', 'a5'])
  printFormat?: string;

  @Optional()
  @IsInt()
  @Min(48)
  @Max(120)
  thermalWidthMm?: number;

  @IsInt()
  rowVersion!: number;
}
