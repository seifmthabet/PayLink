import { Controller, Get } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AppService } from './app.service.js';

@ApiTags('Platform')
@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'Root welcome message' })
  @ApiOkResponse({ description: 'Welcome message', type: String })
  getHello(): string {
    return this.appService.getHello();
  }

  @Public()
  @Get('/health')
  @ApiOperation({ summary: 'Check application health' })
  @ApiOkResponse({ description: 'Service is healthy', type: String })
  healthCheck(): string {
    return 'OK';
  }
}
