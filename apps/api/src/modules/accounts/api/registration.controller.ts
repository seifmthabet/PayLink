import {
  Body,
  Controller,
  Post,
  UsePipes,
} from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { RegisterCustomerService } from '../application/register-customer.service.js';
import type { AuthResult } from '../application/auth-result.js';
import { registerSchema, type RegisterBody } from './account.schemas.js';
import { createRequestValidationPipe } from '../../../common/pipes/validation.pipe.js';

/**
 * Customer registration (FR-1). One transaction creates the Basic account,
 * its wallet and the audit row, then returns an access token.
 */
@ApiTags('Authentication')
@Public()
@Controller('v1/auth')
@UsePipes(createRequestValidationPipe())
export class RegistrationController {
  constructor(
    private readonly registerCustomer: RegisterCustomerService,
  ) {}

  @ApiOperation({
    operationId: 'registerCustomer',
    summary: 'Register a customer',
  })
  @Post('register')
  register(@Body({ schema: registerSchema }) body: RegisterBody): Promise<AuthResult> {
    return this.registerCustomer.register(body);
  }
}
