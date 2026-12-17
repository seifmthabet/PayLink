import { Money } from '@repo/shared-kernel';
import { describeBillerAdapterContract } from './biller-adapter.contract.js';
import { FakeBillerAdapter } from './fake-biller.adapter.js';

// A synchronous biller with a live inquiry (like ElectroCo or AquaCo).
describeBillerAdapterContract(
  'FakeBillerAdapter (sync, live inquiry)',
  () => {
    const adapter = new FakeBillerAdapter();

    return {
      adapter,
      knownAccountInputs: { meterNumber: '12345678' },
      unknownAccountInputs: { meterNumber: '00000000' },
      acceptedAmount: new Money('200.00', 'EGP'),
      arrange: (scenario) => {
        adapter.scenario = scenario;
      },
    };
  },
  { liveInquiry: true, asyncPayments: false },
);

// An asynchronous biller without a live inquiry (like TopUpNet or NetCo).
describeBillerAdapterContract(
  'FakeBillerAdapter (async, no live inquiry)',
  () => {
    const adapter = new FakeBillerAdapter({
      code: 'ASYNCCO',
      liveInquiry: false,
      asyncPayments: true,
    });

    return {
      adapter,
      knownAccountInputs: { meterNumber: '12345678' },
      unknownAccountInputs: { meterNumber: '00000000' },
      acceptedAmount: new Money('50.00', 'EGP'),
      arrange: (scenario) => {
        adapter.scenario = scenario;
      },
    };
  },
  { liveInquiry: false, asyncPayments: true },
);
