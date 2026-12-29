import { SetMetadata } from '@nestjs/common';

export const OWNER_ONLY = 'ownerOnly';

/** Only a person who holds the Owner role may call this. */
export const OwnerOnly = () => SetMetadata(OWNER_ONLY, true);
