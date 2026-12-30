export class SupplierItemDto {
  id!: string;
  name!: string;
  gstin!: string;
  contact!: string;
  phone!: string;
  address!: string;
  city!: string;
  paymentTerms!: string;
  active!: boolean;
}

export class SuppliersListResultDto {
  items!: SupplierItemDto[];
  total!: number;
}
