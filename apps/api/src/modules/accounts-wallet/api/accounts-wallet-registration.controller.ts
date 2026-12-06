import {
  Body,
  Controller,
  Inject,
  Post,
  StandardSchemaValidationPipe,
  UsePipes,
} from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { AccountsWalletService } from '../application/accounts-wallet.service.js';
import {
  registerAccountSchema,
  type RegisterAccountBody,
} from './accounts-wallet.schemas.js';

@Controller('v1/auth')
@UsePipes(new StandardSchemaValidationPipe())
export class AccountsWalletRegistrationController {
  constructor(
    @Inject(AccountsWalletService)
    private readonly accounts: AccountsWalletService,
  ) {}

  @Public()
  @Post('register')
  register(@Body({ schema: registerAccountSchema }) body: RegisterAccountBody) {
    return this.accounts.register(body);
  }
}
