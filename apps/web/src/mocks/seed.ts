import type { Schemas } from '../api/types'
import type { MockSeed } from './db'

const CREATED_AT = '2026-01-05T10:00:00.000Z'

const ELECTROCO = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const AQUACO = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const TOPUPNET = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'

function payment(
  overrides: Partial<Schemas['Payment']> & Pick<Schemas['Payment'], 'id' | 'reference'>,
): Schemas['Payment'] {
  return {
    customerId: '11111111-1111-4111-8111-111111111111',
    billerCode: 'ELECTROCO',
    serviceCode: 'prepaid',
    amount: '210.00',
    fee: '5.00',
    commission: '0.00',
    total: '215.00',
    currency: 'EGP',
    status: 'COMPLETED',
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  }
}

export function createSeed(): MockSeed {
  return {
    accounts: [
      {
        identifier: 'CUST-1001',
        password: 'password123',
        user: {
          id: '11111111-1111-4111-8111-111111111111',
          name: 'Mona Hassan',
          email: 'customer@example.com',
          phone: '+201012345678',
          role: 'customer',
          verificationLevel: 'basic',
          status: 'active',
          createdAt: CREATED_AT,
        },
      },
      {
        identifier: 'AGENT-2001',
        password: 'password123',
        user: {
          id: '22222222-2222-4222-8222-222222222222',
          name: 'Omar Fathy',
          email: 'agent@example.com',
          phone: '+201098765432',
          role: 'agent',
          verificationLevel: 'verified',
          status: 'active',
          createdAt: CREATED_AT,
        },
      },
      {
        identifier: 'SUPPORT-3001',
        password: 'password123',
        user: {
          id: '33333333-3333-4333-8333-333333333333',
          name: 'Salma Nabil',
          email: 'support@example.com',
          phone: '+201055555555',
          role: 'support',
          verificationLevel: 'verified',
          status: 'active',
          createdAt: CREATED_AT,
        },
      },
      {
        identifier: 'ADMIN-4001',
        password: 'password123',
        user: {
          id: '44444444-4444-4444-8444-444444444444',
          name: 'Karim Adel',
          email: 'admin@example.com',
          phone: '+201066666666',
          role: 'admin',
          verificationLevel: 'verified',
          status: 'active',
          createdAt: CREATED_AT,
        },
      },
    ],
    wallets: [
      {
        ownerId: '11111111-1111-4111-8111-111111111111',
        wallet: {
          id: '11111111-aaaa-4aaa-8aaa-111111111111',
          currency: 'EGP',
          availableBalance: '350.00',
          heldBalance: '0.00',
          totalBalance: '350.00',
          updatedAt: CREATED_AT,
        },
      },
      {
        ownerId: '22222222-2222-4222-8222-222222222222',
        wallet: {
          id: '22222222-aaaa-4aaa-8aaa-222222222222',
          currency: 'EGP',
          availableBalance: '1250.00',
          heldBalance: '0.00',
          totalBalance: '1250.00',
          updatedAt: CREATED_AT,
        },
      },
    ],
    transactions: [
      {
        ownerId: '11111111-1111-4111-8111-111111111111',
        entries: [
          {
            id: '11111111-bbbb-4bbb-8bbb-111111111111',
            type: 'top_up',
            amount: '565.00',
            status: 'completed',
            reference: 'TU-2026-0001',
            description: 'Card top-up',
            createdAt: '2026-01-06T09:00:00.000Z',
          },
          {
            id: '11111111-cccc-4ccc-8ccc-111111111111',
            type: 'payment',
            amount: '215.00',
            status: 'completed',
            reference: 'PL-2026-00000042',
            description: 'ElectroCo prepaid meter',
            createdAt: '2026-01-07T12:30:00.000Z',
          },
        ],
      },
    ],
    payments: [
      payment({
        id: '11111111-dddd-4ddd-8ddd-111111111111',
        reference: 'PL-2026-00000042',
      }),
      payment({
        id: '11111111-eeee-4eee-8eee-111111111111',
        reference: 'PL-2026-00000043',
        agentId: '22222222-2222-4222-8222-222222222222',
        amount: '300.00',
        total: '305.00',
        commission: '2.50',
        status: 'SENT_TO_BILLER',
        createdAt: '2026-01-08T15:00:00.000Z',
        updatedAt: '2026-01-08T15:01:00.000Z',
      }),
    ],
    billers: [
      {
        id: ELECTROCO,
        code: 'ELECTROCO',
        name: 'ElectroCo',
        description: 'Prepaid and postpaid electricity bills.',
        isActive: true,
        services: [
          {
            id: 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa',
            code: 'prepaid',
            name: 'Prepaid meter',
            minAmount: '20.00',
            maxAmount: '5000.00',
            isActive: true,
            inputFields: [
              {
                name: 'meterNumber',
                label: 'Meter number',
                type: 'string',
                required: true,
                validation: { minLength: 6, maxLength: 12 },
              },
            ],
          },
          {
            id: 'aaaaaaaa-2222-4222-8222-aaaaaaaaaaaa',
            code: 'postpaid',
            name: 'Postpaid account',
            minAmount: '50.00',
            maxAmount: '20000.00',
            isActive: true,
            inputFields: [
              {
                name: 'accountNumber',
                label: 'Account number',
                type: 'string',
                required: true,
                validation: { minLength: 8, maxLength: 20 },
              },
            ],
          },
        ],
      },
      {
        id: AQUACO,
        code: 'AQUACO',
        name: 'AquaCo',
        description: 'Water and wastewater bills.',
        isActive: true,
        services: [
          {
            id: 'bbbbbbbb-1111-4111-8111-bbbbbbbbbbbb',
            code: 'water',
            name: 'Water account',
            minAmount: '20.00',
            maxAmount: '10000.00',
            isActive: true,
            inputFields: [
              {
                name: 'contractNumber',
                label: 'Contract number',
                type: 'string',
                required: true,
                validation: { minLength: 6, maxLength: 20 },
              },
            ],
          },
        ],
      },
      {
        id: TOPUPNET,
        code: 'TOPUPNET',
        name: 'TopUpNet',
        description: 'Mobile airtime and data bundles.',
        isActive: true,
        services: [
          {
            id: 'cccccccc-1111-4111-8111-cccccccccccc',
            code: 'airtime',
            name: 'Mobile top-up',
            minAmount: '10.00',
            maxAmount: '20000.00',
            isActive: true,
            inputFields: [
              {
                name: 'phoneNumber',
                label: 'Mobile number',
                type: 'string',
                required: true,
                validation: { minLength: 10, maxLength: 15 },
              },
            ],
          },
        ],
      },
    ],
    feeRules: [
      {
        id: 'dddddddd-1111-4111-8111-dddddddddddd',
        billerCode: 'ELECTROCO',
        serviceCode: 'prepaid',
        type: 'fixed',
        fixedAmount: '5.00',
      },
      {
        id: 'dddddddd-2222-4222-8222-dddddddddddd',
        billerCode: 'AQUACO',
        serviceCode: 'water',
        type: 'percentage',
        percentage: 0.015,
        minimumFee: '3.00',
      },
      {
        id: 'dddddddd-3333-4333-8333-dddddddddddd',
        billerCode: 'TOPUPNET',
        serviceCode: 'airtime',
        type: 'tiered',
        tiers: [
          { upTo: '100.00', fee: '2.00' },
          { upTo: '20000.00', fee: '4.00' },
        ],
      },
    ],
  }
}
