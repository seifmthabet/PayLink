import { Controller, Get } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';

@ApiTags('Platform')
@Controller()
export class HealthController {
  @Public()
  @Get('/health')
  @ApiOperation({ summary: 'Check application health' })
  @ApiOkResponse({ description: 'Service is healthy', type: String })
  healthCheck(): string {
    return 'OK';
  }
}
