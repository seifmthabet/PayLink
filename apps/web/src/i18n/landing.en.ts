/**
 * Public landing page copy. Kept separate from the authenticated app copy.
 */
export const landing = {
  brand: 'PayLink',
  skipToContent: 'Skip to content',
  nav: {
    label: 'Landing',
    howItWorks: 'How it works',
    bills: 'Bills',
    agents: 'For agents',
    faq: 'FAQ',
    login: 'Log in',
    start: 'Get started',
    menu: 'Menu',
  },
  hero: {
    eyebrow: 'Egyptian digital wallet & bill payments',
    title: 'Know the total before you pay a bill.',
    description:
      'PayLink is a calm, transparent wallet for household bills. Fund your wallet through an authorized agent, inspect the bill amount and service fee upfront, and keep a verified receipt for every payment.',
    primary: 'Get started',
    secondary: 'Log in',
    preview: {
      biller: 'Electricity bill',
      status: 'Confirmed',
      reference: 'PL-2026-00000042',
      amountLabel: 'Bill amount',
      amount: '350.00',
      feeLabel: 'Service fee',
      fee: '2.50',
      totalLabel: 'Total payable',
      pay: 'Confirm payment',
    },
  },
  how: {
    title: 'How it works',
    steps: [
      {
        title: 'Fund your wallet via an authorized agent',
        detail:
          'Hand cash to a PayLink agent using your account ID. Your available, held, and total EGP balances update immediately.',
      },
      {
        title: 'Look up your bill and see the full price first',
        detail:
          'Choose a biller, enter the account reference, and review the bill amount, service fee, and total before confirming.',
      },
      {
        title: 'Pay once and track every state',
        detail:
          'Funds are held while the biller processes your request and captured only upon confirmation, with a permanent receipt in Payments.',
      },
    ],
  },
  bills: {
    title: 'Bills you can pay',
    items: [
      {
        code: 'ELEC',
        name: 'Electricity',
        detail: 'Prepaid meter recharge and monthly postpaid accounts.',
      },
      {
        code: 'WATR',
        name: 'Water',
        detail: 'Monthly water and wastewater utility bills.',
      },
      {
        code: 'MOBL',
        name: 'Mobile top-up',
        detail: 'Prepaid airtime and mobile recharge.',
      },
      {
        code: 'NET',
        name: 'Internet',
        detail: 'Home broadband and utility account payments.',
      },
    ],
  },
  reliable: {
    title: 'Built for financial clarity',
    items: [
      'Service fees and total payable amounts are shown clearly before you confirm',
      'Idempotent payment protection ensures accidental double clicks never charge twice',
      'Funds are safely held while awaiting biller confirmation and released if a payment is rejected or fails',
      'Available, held, and total balances remain transparent at every step',
    ],
  },
  agents: {
    title: 'For agents',
    body: 'Authorized agents can record customer cash top-ups (`agent_cash`), pay bills on behalf of customers, and track completed payments and commissions from a dedicated workspace.',
    cta: 'Register an account',
  },
  faq: {
    title: 'Frequently asked questions',
    items: [
      {
        question: 'How do I add money to my PayLink wallet?',
        answer:
          'Wallet top-ups are processed in cash through an authorized PayLink agent using your account ID. Card top-ups are not available.',
      },
      {
        question: 'What happens if a payment is still waiting for biller confirmation?',
        answer:
          'The payment remains in a held or unresolved state while the biller responds. Your funds stay reserved and are never charged twice.',
      },
      {
        question: 'Can I be charged twice if I click Pay more than once?',
        answer:
          'No. Every payment confirmation uses an idempotency key so repeated submissions return the original payment result.',
      },
      {
        question: 'What does the fee cost?',
        answer:
          'The exact service fee is calculated during bill inquiry and shown alongside the bill amount and total before you confirm.',
      },
      {
        question: 'What happens if a payment fails?',
        answer:
          'If a payment is rejected or fails, funds are not captured and any held amount is returned to your available wallet balance.',
      },
    ],
  },
  footer: {
    note: 'PayLink — Egyptian digital wallet & bill-payment platform.',
    navLabel: 'Footer',
    login: 'Log in',
    register: 'Register',
    copyright: '© {year} PayLink',
  },
} as const
