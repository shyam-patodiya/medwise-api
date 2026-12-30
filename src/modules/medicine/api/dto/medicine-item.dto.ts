export class MedicineItemDto {
  id!: string;
  type!: string;
  doctorId!: string;
  brand!: string;
  generic!: string;
  strength!: string;
  form!: string;
  packDescription!: string;
  unitsPerPack!: number;
  unitName!: string;
  manufacturer!: string;
  hsn!: string;
  gstRate!: number;
  schedule!: string;
  /** Rupees. */
  mrp!: number;
  lowStockLevel!: number;
  lowStockPct!: number | null;
  targetStock!: number | null;
  minAge!: number | null;
  maxAge!: number | null;
  barcode!: string;
  allowLooseSale!: boolean;
  remarks!: string;
  active!: boolean;
}

export class MedicinesListResultDto {
  items!: MedicineItemDto[];
  total!: number;
}
