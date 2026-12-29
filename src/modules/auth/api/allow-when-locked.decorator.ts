import { SetMetadata } from '@nestjs/common';

export const ALLOW_WHEN_LOCKED = 'allowWhenLocked';

/** A route that still answers while the counter is locked (AUT-04). */
export const AllowWhenLocked = () => SetMetadata(ALLOW_WHEN_LOCKED, true);
