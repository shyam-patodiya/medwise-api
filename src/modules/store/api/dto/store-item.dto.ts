export class StoreItemDto {
  id!: string;
  code!: string;
  billPrefix!: string;
  status!: 'active' | 'suspended';
  storeType!: 'R' | 'C' | 'H';
  name!: string;
  companyName!: string;
  address!: string;
  city!: string;
  district!: string | null;
  stateCode!: string;
  gstin!: string | null;
  phone!: string | null;
  drugLicenceNo!: string | null;
  otherLicenceNos!: string | null;
  /** A data URL. */
  logo!: string | null;
  openedOn!: string | null;
  rowVersion!: number;
}
