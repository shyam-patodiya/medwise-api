import {
  AdviserDto,
  GstVerificationDto,
  TaxEvidenceDto,
} from './tax-inputs.dto.js';

export class TaxStepDto {
  at!: string;
  byName!: string;
}

export class TaxCheckResultDto extends TaxStepDto {
  ok!: boolean;
  note!: string;
  verification!: GstVerificationDto | null;
}

export class EntityNameDto {
  name!: string;
  /** Empty when the name applies from the start. */
  from!: string;
}

export class LegalEntityDto {
  id!: string;
  accountId!: string;
  /** Empty until the first GSTIN is added. */
  pan!: string;
  names!: EntityNameDto[];
  status!: 'active' | 'closed';
  /** In force today. */
  legalName!: string;
}

export class GstRegistrationDto {
  id!: string;
  legalEntityId!: string;
  gstin!: string;
  tradeName!: string;
  stateCode!: string;
  status!: 'active' | 'closed';
  closedOn!: string;
  closeReason!: string;
}

export class RegistrationWithStoresDto extends GstRegistrationDto {
  /** Names of the stores under it today. */
  stores!: string[];
}

export class TaxPostingDto {
  ok!: boolean;
  status!: 'registered' | 'unregistered' | 'pending';
  block!:
    | 'missing'
    | 'waiting'
    | 'returned'
    | 'later'
    | 'registration'
    | 'entity'
    | 'configuration'
    | null;
  reason!: string;
  gstin!: string;
  legalName!: string;
}

export class TaxProfileDto {
  id!: string;
  storeId!: string;
  legalEntityId!: string;
  status!: 'registered' | 'unregistered';
  gstRegistrationId!: string | null;
  from!: string;
  /** Last day, or empty while open. */
  to!: string;
  evidence!: TaxEvidenceDto;
  adviser!: AdviserDto | null;
  note!: string;
  submitted!: TaxStepDto;
  check!: TaxCheckResultDto | null;
  withdrawn!: TaxStepDto | null;
  configurationId!: string | null;
  state!: 'waiting' | 'returned' | 'withdrawn' | 'current' | 'later' | 'ended';
  gstin!: string;
  legalName!: string;
}

export class NameChangeDto {
  id!: string;
  legalEntityId!: string;
  from!: string;
  to!: string;
  effectiveFrom!: string;
  evidence!: TaxEvidenceDto;
  note!: string;
  submitted!: TaxStepDto;
  check!: TaxCheckResultDto | null;
  withdrawn!: TaxStepDto | null;
  /** First day the new name is used, or empty. */
  usedFrom!: string;
  state!: 'waiting' | 'returned' | 'withdrawn' | 'done';
  accountName!: string;
  gstins!: string[];
}

export class TaxOverviewDto {
  entity!: LegalEntityDto | null;
  registrations!: RegistrationWithStoresDto[];
  names!: NameChangeDto[];
  posting!: TaxPostingDto;
  stateCode!: string;
  /** Newest first. */
  profiles!: TaxProfileDto[];
  /** The earliest day a new status can start, or empty. */
  earliest!: string;
}

export class TaxCheckDto extends TaxProfileDto {
  accountId!: string;
  accountName!: string;
  storeName!: string;
  stateCode!: string;
}

export class TaxChecksListDto {
  items!: TaxCheckDto[];
  total!: number;
}
