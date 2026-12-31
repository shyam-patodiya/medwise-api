export class ContactViewDto {
  type!: 'mobile' | 'email';
  masked!: string;
  confirmed!: boolean;
}

export class ContactChangeStartedDto {
  requestId!: string;
  /** Masked. */
  sentTo!: string;
}

export class SentToDto {
  sentTo!: string;
}

export class RecoveryStartedDto {
  recoveryId!: string;
  /** Shown once. Give it to the person. */
  reference!: string;
  expiresAt!: Date;
}

export class RecoveryResultDto {
  state!: 'completed' | 'awaiting_approval';
}

export class OpenRecoveryDto {
  recoveryId!: string;
  userId!: string;
  userName!: string;
  startedByName!: string;
  startedAt!: Date;
  expiresAt!: Date;
  state!: 'started' | 'awaiting_approval' | 'approved';
  /** Masked. null until the person has confirmed it. */
  newContact!: string | null;
}
