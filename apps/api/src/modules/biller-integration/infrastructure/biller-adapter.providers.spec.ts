import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { DATABASE_CONNECTION, DATABASE_POOL } from '../../../database/index.js';
import {
  FAKE_BILLER_CODE,
  FakeBillerAdapter,
} from '../../../../test/contracts/fake-biller.adapter.js';
import { BillerAdapterFactory } from '../application/biller-adapter.factory.js';
import {
  NETCO_BATCH_OPTIONS,
  NETCO_BATCH_STORE,
} from '../application/netco-batch.port.js';
import { BILLER_ADAPTER_FACTORY } from '../application/ports/biller-adapter.port.js';
import { BillerIntegrationModule } from '../biller-integration.module.js';
import { billerAdapterProviders } from './biller-adapter.providers.js';
import { BILLER_ADAPTER_CLASSES } from './biller-adapters.registry.js';

/**
 * Hard case 8: a new biller needs one adapter class and one registration line,
 * and no other module changes. These tests register a fifth, fake biller the
 * way a real one would be, using nothing but this module's own providers.
 */
describe('registering a biller adapter', () => {
  const netCoDependencies = [
    { provide: NETCO_BATCH_STORE, useValue: {} },
    {
      provide: NETCO_BATCH_OPTIONS,
      useValue: {
        pollIntervalMs: 30_000,
        retryDelayMs: 60_000,
        maxRetryDelayMs: 3_600_000,
        leaseMs: 180_000,
        uploadTime: '00:00',
        timeZone: 'Africa/Cairo',
      },
    },
  ];

  it('makes a new biller available by code with one adapter class', async () => {
    const moduleRef = await Test.createTestingModule({
      providers: billerAdapterProviders([FakeBillerAdapter]),
    }).compile();

    const factory = moduleRef.get<BillerAdapterFactory>(BILLER_ADAPTER_FACTORY);

    expect(factory.forCode(FAKE_BILLER_CODE)).toBeInstanceOf(FakeBillerAdapter);
  });

  it('adds the new biller next to the registered ones without touching them', async () => {
    const moduleRef = await Test.createTestingModule({
      // The one registration line: the existing registry plus the new class.
      providers: billerAdapterProviders([
        ...BILLER_ADAPTER_CLASSES,
        FakeBillerAdapter,
      ]).concat(netCoDependencies),
    }).compile();

    const factory = moduleRef.get<BillerAdapterFactory>(BILLER_ADAPTER_FACTORY);
    const existingCodes = BILLER_ADAPTER_CLASSES.map(
      (Adapter) => moduleRef.get(Adapter).code,
    );

    expect(factory.registeredCodes()).toEqual(
      [...existingCodes, FAKE_BILLER_CODE].sort(),
    );
  });

  it('fails at startup when two classes claim the same biller code', async () => {
    class SecondFifthBillerAdapter extends FakeBillerAdapter {}

    await expect(
      Test.createTestingModule({
        providers: billerAdapterProviders([
          FakeBillerAdapter,
          SecondFifthBillerAdapter,
        ]),
      }).compile(),
    ).rejects.toThrow(/More than one adapter is registered/);
  });

  it('starts the real module and exports the factory', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [() => ({ TOPUPNET_CALLBACK_SECRET: 'test-secret' })],
        }),
        BillerIntegrationModule,
      ],
    })
      .overrideProvider(DATABASE_POOL)
      .useValue({
        ended: true,
        ending: false,
        end: async () => undefined,
      })
      .overrideProvider(DATABASE_CONNECTION)
      .useValue({})
      .compile();

    expect(moduleRef.get(BILLER_ADAPTER_FACTORY)).toBeInstanceOf(
      BillerAdapterFactory,
    );
    await moduleRef.close();
  });
});
