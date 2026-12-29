import { IsUUID } from 'class-validator';

export class ChooseStoreDto {
  @IsUUID()
  storeId!: string;
}
