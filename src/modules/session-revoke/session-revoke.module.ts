import { Module } from '@nestjs/common';
import { SessionRevokeService } from './application/session-revoke.service.js';

// A leaf with no imports, so the user module can end sessions without a circle with AuthModule.
@Module({
  providers: [SessionRevokeService],
  exports: [SessionRevokeService],
})
export class SessionRevokeModule {}
