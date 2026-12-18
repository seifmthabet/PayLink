import {
  Body,
  Controller,
  HttpCode,
  Post,
  UsePipes,
} from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { LoginService } from '../application/login.service.js';
import type { AuthResult } from '../application/auth-result.js';
import { loginSchema, type LoginBody } from './account.schemas.js';
import { createRequestValidationPipe } from '../../../common/pipes/validation.pipe.js';

@ApiTags('Authentication')
@Public()
@Controller('v1/auth')
@UsePipes(createRequestValidationPipe())
export class LoginController {
  constructor(private readonly loginService: LoginService) {}

  @ApiOperation({
    operationId: 'login',
    summary: 'Log in',
  })
  @Post('login')
  @HttpCode(200)
  login(@Body({ schema: loginSchema }) body: LoginBody): Promise<AuthResult> {
    return this.loginService.login(body);
  }
}
