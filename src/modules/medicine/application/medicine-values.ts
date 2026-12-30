import { DatabaseError } from 'pg';
import { ApiException } from '../../../common/errors/api-error.exception.js';
import type { CreateMedicineDto } from '../api/dto/create-medicine.dto.js';

// The screens and the database use different words for two types and one schedule.
export const DB_TYPE = {
  medicine: 'medicine',
  product: 'other',
  lab: 'lab',
  consultation: 'consult',
} as const;
export const dbSchedule = (schedule: string) =>
  schedule === 'NARC' ? 'NDPS' : schedule;

const invalid = (message: string, field: string) =>
  new ApiException(400, 'VALIDATION', message, field);

/** The columns of a medicine, in the order of the INSERT and the UPDATE. Money is stored in paise. */
export function medicineValues(dto: CreateMedicineDto): unknown[] {
  const stocked = dto.type === 'medicine' || dto.type === 'product';
  // A test or a consultation has no maker, pack or unit.
  const text = (value: string) => (stocked ? value : value || null);
  if (stocked && !dto.manufacturer)
    throw invalid('Enter the manufacturer.', 'manufacturer');
  if (!stocked && (dto.schedule !== 'OTC' || dto.unitsPerPack !== 1)) {
    throw invalid(
      'A test or consultation is OTC, one unit per pack.',
      dto.schedule !== 'OTC' ? 'schedule' : 'unitsPerPack',
    );
  }
  if (dto.minAge != null && dto.maxAge != null && dto.minAge > dto.maxAge) {
    throw invalid('The highest age is below the lowest age.', 'maxAge');
  }
  const share = dto.lowStockPct != null && dto.targetStock != null;
  return [
    DB_TYPE[dto.type],
    dto.brand,
    text(dto.generic),
    dto.strength || null,
    text(dto.form),
    text(dto.packDescription),
    dto.unitsPerPack,
    text(dto.unitName),
    dto.manufacturer || null,
    dto.type === 'consultation' ? dto.doctorId : null,
    dto.hsn,
    dto.gstRate,
    dbSchedule(dto.schedule),
    dto.minAge ?? null,
    dto.maxAge ?? null,
    Math.round(dto.mrp * 100),
    dto.allowLooseSale ? 'yes' : 'no',
    share ? 'pct' : 'units',
    share ? dto.lowStockPct : dto.lowStockLevel,
    dto.targetStock ?? null,
    dto.remarks ?? null,
    dto.active,
  ];
}

/** Names the field when the database refuses a medicine. */
export function medicineRefused(error: unknown): never {
  if (error instanceof DatabaseError) {
    if (error.constraint === 'medicine_once') {
      throw new ApiException(
        409,
        'DUPLICATE',
        'This item is already in the catalogue.',
        'brand',
      );
    }
    if (error.constraint === 'medicine_barcode_pkey') {
      throw new ApiException(
        409,
        'DUPLICATE',
        'Another medicine already uses this barcode.',
        'barcode',
      );
    }
    if (error.code === '23503' && error.constraint?.includes('doctor')) {
      throw invalid('Choose the doctor.', 'doctorId');
    }
  }
  throw error;
}
