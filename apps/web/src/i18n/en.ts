/**
 * Every user-facing string lives here. The app currently ships English only;
 * keeping lookups central makes a second locale a file, not a refactor.
 */
export const en = {
  app: {
    name: 'PayLink',
    description: 'Bill payments and wallet',
    tagline: 'University project',
    skipToContent: 'Skip to content',
  },
  nav: {
    label: 'Main',
    menu: 'Menu',
    closeMenu: 'Close menu',
    wallet: 'Wallet',
    pay: 'Pay a bill',
    payments: 'Payments',
    support: 'Support',
    admin: 'Admin',
    design: 'Design system',
  },
  common: {
    loading: 'Loading',
    retry: 'Try again',
    dismiss: 'Dismiss',
    currency: 'EGP',
  },
  components: {
    button: {
      primary: 'Primary',
      ghost: 'Ghost',
      danger: 'Danger',
      loading: 'Saving…',
      disabled: 'Disabled',
      submit: 'Continue',
    },
    tag: {
      gray: 'Draft',
      green: 'Completed',
      red: 'Failed',
      yellow: 'Pending',
      blue: 'Processing',
    },
    empty: {
      title: 'Nothing here yet',
      description: 'This space fills up once there is data to show.',
    },
    error: {
      title: 'Something went wrong',
      message: 'We could not load this content.',
    },
    toast: {
      info: 'Heads up: this is a demo.',
      success: 'Payment saved.',
      danger: 'Could not reach the API.',
    },
  },
  pages: {
    login: {
      title: 'Sign in',
      description: 'Use the phone number or email linked to your PayLink account.',
      identifier: 'Email or phone',
      identifierHint: 'For example, 01012345678.',
      password: 'Password',
      submit: 'Sign in',
      noAccount: 'New to PayLink?',
      registerLink: 'Create an account',
    },
    register: {
      title: 'Create an account',
      description: 'Register as a customer to pay bills and keep a wallet balance.',
      name: 'Full name',
      phone: 'Phone number',
      email: 'Email',
      password: 'Password',
      passwordHint: 'At least 8 characters.',
      submit: 'Create account',
      haveAccount: 'Already registered?',
      loginLink: 'Sign in',
    },
    wallet: {
      title: 'Wallet',
      description: 'Your available balance and recent wallet activity.',
      balanceLabel: 'Available balance',
      emptyTitle: 'No wallet activity yet',
      emptyDescription: 'Top-ups and bill payments will appear here.',
    },
    pay: {
      title: 'Pay a bill',
      description: 'Choose a biller, review the fees, then confirm the payment.',
      emptyTitle: 'Biller selection is not connected yet',
      emptyDescription: 'The next milestone loads the biller catalog from the API.',
    },
    payments: {
      title: 'Payments',
      description: 'Every payment you started, newest first.',
      emptyTitle: 'No payments yet',
      emptyDescription: 'Paid and pending bills will be listed here.',
    },
    paymentDetail: {
      title: 'Payment',
      description: 'Status, timeline and receipt for one payment.',
      reference: 'Reference',
      emptyTitle: 'Payment details are not connected yet',
      emptyDescription:
        'This route will read the payment by its reference from the API.',
      missingReference: 'No reference in the URL.',
    },
    support: {
      title: 'Support',
      description:
        'Look up a payment and help the customer understand what happened.',
      emptyTitle: 'Payment lookup is not connected yet',
      emptyDescription:
        'Support search will use the support endpoint in a later milestone.',
    },
    admin: {
      title: 'Admin',
      description: 'Operational view for accounts, billers and failed payments.',
      emptyTitle: 'Admin tools are not connected yet',
      emptyDescription: 'This area will be limited to the admin role.',
    },
    design: {
      title: 'Design system',
      description:
        'Every component and token, in one page. Change your OS theme to check both palettes.',
      sections: {
        layout: 'Layout and sidebar',
        type: 'Typography and money',
        buttons: 'Buttons',
        tags: 'Status tags',
        fields: 'Fields',
        feedback: 'Feedback',
        toast: 'Toast',
      },
      fields: {
        email: 'Email',
        emailHint: 'Used for receipts.',
        emailPlaceholder: 'you@example.com',
        phone: 'Phone number',
        phoneValue: '01012345678',
        amount: 'Amount',
        amountPlaceholder: '350.00',
        amountError: 'Enter an amount like 350.00.',
        reference: 'Reference',
        referenceValue: 'PL-2026-0001',
      },
      typeBody:
        'Body text is 15px with a calm line height. Page titles use the same family at 32px.',
      typeMuted:
        'Muted copy explains context without competing with the content.',
      moneyLabel: 'Amount',
      buttonLoadingNote: 'The loading button disables itself and keeps its label.',
      buttonDisabledNote: 'Disabled controls stay readable, not invisible.',
      tagNote: 'Tags are tinted pills; the tone never depends on colour alone.',
      fieldNote: 'Inputs are labelled, and hints and errors use aria-describedby.',
      feedbackNote: 'Empty and error states sit in the content column.',
      retryNote: 'Retry is a no-op here; real pages pass a handler.',
      spinnerNote: 'The spinner is announced as a status while it is visible.',
      toastNote: 'Toasts are polite live regions; the close button is optional.',
      layoutNote:
        'This page already sits inside the collapsible Layout and Sidebar, so both are visible in context.',
    },
  },
} as const
