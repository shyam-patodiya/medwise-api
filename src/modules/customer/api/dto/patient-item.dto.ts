export class PatientAgeDto {
  years!: number;
  /** The day the age was recorded. */
  on!: string;
}

export class PatientConsentDto {
  at!: Date;
  byName!: string;
}

export class PatientItemDto {
  id!: string;
  phone!: string;
  name!: string;
  address!: string;
  dob!: string;
  age!: PatientAgeDto | null;
  consent!: PatientConsentDto | null;
  /** 0 until billing is built. */
  dues!: number;
  storeCredit!: number;
  creditHere!: number;
}

export class PatientsListResultDto {
  items!: PatientItemDto[];
  total!: number;
}
