import { Module } from '@nestjs/common';
import { UserDirectoryService } from './application/user-directory.service.js';

// What other modules may ask about users. Apart from UserModule, which imports RoleModule.
@Module({
  providers: [UserDirectoryService],
  exports: [UserDirectoryService],
})
export class UserLookupModule {}
