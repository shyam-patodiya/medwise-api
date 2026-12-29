import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC = 'isPublic';

/** Opens a route without sign-in. Write the reason next to it. */
export const Public = () => SetMetadata(IS_PUBLIC, true);
