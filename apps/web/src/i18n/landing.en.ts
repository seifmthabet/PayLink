/**
 * Public landing page copy. It is separate from the signed-in app strings so
 * the demo page can change without touching the product UI.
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
    title: 'Know the total before you pay a bill.',
    description:
      'PayLink is a wallet for paying household bills. Add money, look up a bill, and see the service fee and full total before you confirm.',
    primary: 'Get started',
    secondary: 'Log in',
    preview: {
      biller: 'Electricity bill',
      status: 'Processing',
      amountLabel: 'Bill',
      amount: '350.00',
      feeLabel: 'Service fee',
      fee: '2.50',
      totalLabel: 'Total',
      pay: 'Pay',
    },
  },
  how: {
    title: 'How it works',
    steps: [
      {
        title: 'Add money to your wallet',
        detail:
          'Top up with a simulated card payment, or ask an agent to record cash.',
      },
      {
        title: 'Look up your bill and see the full price first',
        detail:
          'Choose a biller, enter the reference, and review the bill amount, service fee and total.',
      },
      {
        title: 'Pay and get a receipt',
        detail:
          'Confirm once. PayLink shows the payment status and keeps a receipt in Payments.',
      },
    ],
  },
  bills: {
    title: 'Bills you can pay',
    items: [
      {
        emoji: '⚡',
        name: 'Electricity',
        detail: 'Pay a monthly electricity bill.',
      },
      {
        emoji: '💧',
        name: 'Water',
        detail: 'Pay a monthly water bill.',
      },
      {
        emoji: '📱',
        name: 'Mobile top-up',
        detail: 'Add credit to a prepaid phone.',
      },
      {
        emoji: '🌐',
        name: 'Internet',
        detail: 'Pay a home internet bill.',
      },
    ],
  },
  reliable: {
    title: 'Why it is reliable',
    items: [
      'You see the fee and total before you pay',
      'Paying twice by accident only charges you once',
      'Money is held until the biller confirms, and returned if the payment fails',
      'You get a receipt for every payment',
    ],
  },
  agents: {
    title: 'For agents',
    body: 'Agents can pay bills on behalf of customers and earn a commission on each completed payment. Each payment is recorded against the customer account.',
    cta: 'Register as an agent',
  },
  faq: {
    title: 'FAQ',
    items: [
      {
        question: 'What happens if a payment takes a long time?',
        answer:
          'The money stays held while the biller confirms. You can follow the status in Payments.',
      },
      {
        question: 'Can I be charged twice?',
        answer:
          'No. If the same payment is submitted twice, PayLink treats it as one payment.',
      },
      {
        question: 'What does the fee cost?',
        answer:
          'The service fee is shown with the bill amount and the total before you confirm.',
      },
      {
        question: 'What if a payment fails?',
        answer: 'The held money is returned to your wallet.',
      },
      {
        question: 'Is this a real payment service?',
        answer:
          'No. PayLink is a university demo project. No real money moves.',
      },
    ],
  },
  footer: {
    note: 'PayLink is a university demo project. No real money moves.',
    navLabel: 'Footer',
    login: 'Log in',
    register: 'Register',
    copyright: '© {year} PayLink',
  },
} as const
