import { SetMetadata } from '@nestjs/common';

export const BEFORE_ANY_STORE = 'beforeAnyStore';

/** An Owner who has no store yet may use this route without choosing one. */
export const BeforeAnyStore = () => SetMetadata(BEFORE_ANY_STORE, true);
