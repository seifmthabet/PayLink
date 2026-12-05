import {
  Controller,
  Get,
  Inject,
  Param,
  StandardSchemaValidationPipe,
  UsePipes,
} from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { EntityNotFoundError } from '../../../common/errors/domain.error.js';
import { Roles } from '../../../common/auth/roles.decorator.js';
import { Role } from '../../../common/auth/roles.enum.js';
import {
  CATALOG_QUERY_PORT,
  type BillerDetailsView,
  type BillerListItem,
  type CatalogQueryPort,
} from '../application/ports/catalog-query.port.js';
import { billerCodeSchema } from './catalog.schemas.js';

/**
 * Public catalog (P2-19): active billers and the fields customers must submit.
 * The read side is a separate port so other modules never import the Drizzle
 * schema or the admin write model.
 */
@ApiBearerAuth()
@Roles(Role.Customer, Role.Agent)
@Controller('v1/billers')
@UsePipes(new StandardSchemaValidationPipe())
export class BillerCatalogController {
  constructor(
    @Inject(CATALOG_QUERY_PORT)
    private readonly catalog: CatalogQueryPort,
  ) {}

  @Get()
  async listBillers(): Promise<{ data: BillerListItem[] }> {
    return { data: await this.catalog.listActiveBillers() };
  }

  @Get(':code')
  async getBiller(
    @Param('code', { schema: billerCodeSchema }) code: string,
  ): Promise<BillerDetailsView> {
    const biller = await this.catalog.findActiveBillerByCode(code);

    if (!biller) {
      throw new EntityNotFoundError(
        'Biller not found',
        'CATALOG_BILLER_NOT_FOUND',
        { code },
      );
    }

    return biller;
  }
}
