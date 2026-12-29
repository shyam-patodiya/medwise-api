export class StoreSettingsItemDto {
  expiryWarningDays!: number;
  sessionTimeoutMin!: number;
  pinLength!: number;
  h1RetentionYears!: number;
  discountLimitPct!: number;
  negativeStockAllowed!: boolean;
  printFormat!: 'thermal' | 'a4' | 'a5';
  thermalWidthMm!: number;
  rowVersion!: number;
}
