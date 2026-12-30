import { SetMetadata } from '@nestjs/common';

export const PLATFORM_ONLY = 'platformOnly';

/** Only a System Administrator of Logicwise may call this. */
export const PlatformOnly = () => SetMetadata(PLATFORM_ONLY, true);
