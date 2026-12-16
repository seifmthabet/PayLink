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
            direction: 'credit',
            amount: '565.00',
            currency: 'EGP',
            status: 'completed',
            reference: 'TU-2026-0001',
            paymentReference: null,
            description: 'Card top-up',
            createdAt: '2026-01-06T09:00:00.000Z',
          },
          {
            id: '11111111-cccc-4ccc-8ccc-111111111111',
            type: 'payment',
            direction: 'debit',
            amount: '215.00',
            currency: 'EGP',
            status: 'completed',
            reference: 'PL-2026-00000042',
            paymentReference: 'PL-2026-00000042',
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
            amountMode: 'fixed',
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
            amountMode: 'fixed',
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
            amountMode: 'fixed',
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
            amountMode: 'open',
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
        percentage: '1.5',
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
    notifications: [
      {
        ownerId: '11111111-1111-4111-8111-111111111111',
        entries: [
          {
            id: 'eeeeeeee-1111-4111-8111-111111111111',
            type: 'sms',
            title: 'Payment confirmed',
            message: 'ElectroCo payment PL-2026-00000042 for EGP 215.00 succeeded.',
            status: 'sent',
            createdAt: '2026-01-07T12:30:05.000Z',
          },
          {
            id: 'eeeeeeee-2222-4222-8222-222222222222',
            type: 'email',
            title: 'Wallet topped up',
            message: 'Your wallet was credited with EGP 565.00 (TU-2026-0001).',
            status: 'sent',
            createdAt: '2026-01-06T09:00:10.000Z',
          },
          {
            id: 'eeeeeeee-3333-4333-8333-333333333333',
            type: 'push',
            title: 'Payment sent to biller',
            message: 'We sent payment PL-2026-00000043 to ElectroCo and are awaiting confirmation.',
            status: 'pending',
            createdAt: '2026-01-08T15:01:05.000Z',
          },
        ],
      },
    ],
    reconciliationItems: [
      {
        id: 'ffffffff-1111-4111-8111-ffffffffffff',
        paymentReference: 'PL-2026-00000042',
        billerCode: 'ELECTROCO',
        differenceType: 'amount_mismatch',
        payLinkAmount: '215.00',
        billerAmount: '210.00',
        status: 'unreviewed',
        notes: '',
        createdAt: '2026-01-09T08:00:00.000Z',
      },
      {
        id: 'ffffffff-2222-4222-8222-ffffffffffff',
        paymentReference: 'PL-2026-00000043',
        billerCode: 'ELECTROCO',
        differenceType: 'status_mismatch',
        payLinkAmount: '305.00',
        billerAmount: '305.00',
        status: 'reviewed',
        notes: 'Awaiting biller batch settlement confirmation.',
        reviewedBy: '33333333-3333-4333-8333-333333333333',
        createdAt: '2026-01-09T09:15:00.000Z',
      },
    ],
    promotions: [
      {
        id: '77777777-1111-4111-8111-777777777777',
        billerCode: 'ELECTROCO',
        startsAt: '2026-01-01T00:00:00.000Z',
        endsAt: '2026-02-01T23:59:59.000Z',
        isActive: true,
      },
    ],
    settings: [
      {
        key: 'limits.daily.basic',
        value: '5000.00',
        type: 'string',
        description: 'Daily payment limit for basic accounts',
        updatedAt: '2026-01-05T10:00:00.000Z',
        updatedBy: null,
      },
      {
        key: 'payments.velocity.maxAttempts',
        value: 5,
        type: 'integer',
        description: 'Maximum payment attempts per velocity window',
        updatedAt: '2026-01-05T10:00:00.000Z',
        updatedBy: null,
      },
      {
        key: 'fees.defaultRate',
        value: 1.5,
        type: 'number',
        description: 'Default fallback fee percentage',
        updatedAt: '2026-01-05T10:00:00.000Z',
        updatedBy: null,
      },
      {
        key: 'features.maintenanceMode',
        value: false,
        type: 'boolean',
        description: 'Enable maintenance banner across payment channels',
        updatedAt: '2026-01-05T10:00:00.000Z',
        updatedBy: null,
      },
    ],
    reconciliationJobs: [
      {
        id: '88888888-1111-4111-8111-888888888888',
        businessDate: '2026-01-08',
        status: 'completed',
        createdAt: '2026-01-09T02:00:00.000Z',
        itemsFound: 42,
        itemsFlagged: 2,
        completedAt: '2026-01-09T02:00:45.000Z',
        errorMessage: null,
      },
    ],
    auditLogs: [
      {
        id: '99999999-1111-4111-8111-999999999999',
        actorId: '44444444-4444-4444-8444-444444444444',
        action: 'fee_rule.updated',
        resourceType: 'fee_rule',
        resourceId: 'dddddddd-1111-4111-8111-dddddddddddd',
        reason: 'Updated prepaid electricity fee',
        metadata: { fixedAmount: '5.00' },
        createdAt: '2026-01-06T11:00:00.000Z',
      },
      {
        id: '99999999-2222-4222-8222-999999999999',
        actorId: '33333333-3333-4333-8333-333333333333',
        action: 'account.verified',
        resourceType: 'account',
        resourceId: '11111111-1111-4111-8111-111111111111',
        reason: 'KYC document check',
        metadata: { level: 'basic' },
        createdAt: '2026-01-05T14:20:00.000Z',
      },
    ],
  }
}
