import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AppService } from './app.service.js';
import { Public } from './modules/auth/api/public.decorator.js';

@ApiTags('app')
@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  // Open: a simple "the API runs" check. It returns no data.
  @Public()
  @Get()
  @ApiOperation({ summary: 'Check that the API is running' })
  getHello(): string {
    return this.appService.getHello();
  }
}
