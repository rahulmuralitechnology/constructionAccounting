import { matchPath } from 'react-router';

/**
 * Plain-English "what is this page?" help, matched by route.
 * Same writing rules as plainHelp.ts: short sentences, everyday words,
 * explain any tax or accounting word where it appears.
 *
 * The six main entry forms (new/edit bill, invoice, expense, voucher, payment, receipt)
 * already carry their own tip beside the page title, so they are not listed here.
 * Order matters: the first matching pattern wins, so put specific paths before general ones.
 */
const PAGE_HELP: ReadonlyArray<readonly [pattern: string, text: string]> = [
  // Home and account
  ['/home', 'Your starting point. Pick a company to work in, or see what needs your attention.'],
  [
    '/security',
    'Change your password and set up the extra login code (two-step login) on your phone.',
  ],
  [
    '/search',
    'Find anything by typing a name, number or amount: bills, invoices, contacts, projects.',
  ],
  [
    '/notifications',
    'Messages for you, like items waiting for your approval or bills that are due.',
  ],
  [
    '/c/:companyId/notifications',
    'Messages for you about this company, like approvals waiting or bills due.',
  ],
  [
    '/sync-issues',
    'Entries made offline that could not be saved to the server. Open each one to fix and try again.',
  ],
  ['/mcp', 'Connect AI assistants to this app. Most users do not need this page.'],
  ['/help', 'Guides and answers to common questions about using the app.'],
  ['/about', 'Version and licence information about this app.'],
  [
    '/devices',
    'Computers and phones allowed to use this app. Remove any device you no longer use.',
  ],
  ['/users', 'People who can log in. Invite someone new or change what they are allowed to do.'],
  [
    '/users/:id',
    'Details for one person: which companies they can use and what they are allowed to do.',
  ],
  ['/server', 'Settings for connecting this computer to your office server.'],

  // Companies and group (owner) pages
  [
    '/companies/new',
    'Add a new company. You can add its accounts, bank and contacts after saving.',
  ],
  ['/companies/:id', 'Details of one company, like its name, address and GST number.'],
  ['/companies', 'All companies you run in this app. Open one to start working in it.'],
  [
    '/backups',
    'Copies of your data kept safe in case something goes wrong. Make one before big changes.',
  ],
  [
    '/owner-dashboard',
    'A quick look across all your companies: cash, money owed to you and money you owe.',
  ],
  ['/owner-approvals', 'Items from all your companies that are waiting for your OK.'],
  [
    '/cash-position',
    'How much money is in your bank and cash accounts across all companies today.',
  ],
  [
    '/inter-company',
    'Money moving between your own companies, like a loan from one company to another.',
  ],
  [
    '/group/account-mapping',
    'Match each company’s accounts to one shared list, so group totals add up correctly.',
  ],
  [
    '/group/consolidation',
    'Combined reports for all your companies together, as if they were one business.',
  ],
  [
    '/group/cash-flow',
    'Where money came from and where it went, across all your companies together.',
  ],

  // Company overview and projects
  [
    '/c/:companyId/overview',
    'A summary of this company: cash in hand, money owed, items to approve and setup steps.',
  ],
  [
    '/c/:companyId/projects/:projectId',
    'Everything about one project: its costs, bills, invoices and how much profit it is making.',
  ],
  [
    '/c/:companyId/projects',
    'Your building jobs. Each project keeps its own costs and income so you can see if it makes money.',
  ],
  [
    '/c/:companyId/approvals',
    'Items waiting for someone to say OK before they count. Approve or send back with a note.',
  ],
  [
    '/c/:companyId/approval-workflows',
    'Rules for who must approve what, for example bills above ₹50,000 need the owner’s OK.',
  ],

  // Contacts
  [
    '/c/:companyId/parties/new',
    'Add a supplier, client or worker you deal with. Their GST number and bank details are optional.',
  ],
  [
    '/c/:companyId/parties/:partyId',
    'Everything about one contact: details, bills, invoices and how much is still owed either way.',
  ],
  [
    '/c/:companyId/parties',
    'Your suppliers, clients and workers. Add them once and pick them on bills and invoices.',
  ],

  // Purchases
  [
    '/c/:companyId/bills/:billId',
    'One supplier bill. See what was bought, what is paid and what is still owed.',
  ],
  [
    '/c/:companyId/bills',
    'All bills from suppliers. Filter to see unpaid ones, or add a new bill.',
  ],
  [
    '/c/:companyId/recurring-bills',
    'Bills that come every month, like rent. Set them up once and the app creates them for you.',
  ],
  ['/c/:companyId/payments/:paymentId', 'One payment made to a supplier, and which bills it paid.'],
  ['/c/:companyId/payments', 'All money paid to suppliers. Add a new payment when you pay a bill.'],
  [
    '/c/:companyId/payables',
    'Bills you still have to pay, grouped by how late they are. Pay the oldest ones first.',
  ],
  [
    '/c/:companyId/retention-payable',
    'Money you held back from suppliers until their work is checked. Release it when the work is OK.',
  ],

  // Sales
  [
    '/c/:companyId/invoices/:invoiceId',
    'One invoice to a client. See what was billed, what they paid and what is still due.',
  ],
  [
    '/c/:companyId/invoices',
    'All invoices sent to clients. Filter to see unpaid ones, or create a new invoice.',
  ],
  [
    '/c/:companyId/retention-releases/:releaseId',
    'Money your client held back that is now being paid to you after the work was checked.',
  ],
  [
    '/c/:companyId/receipts/:receiptId',
    'One payment received from a client, and which invoices it paid.',
  ],
  [
    '/c/:companyId/receipts',
    'All money received from clients. Add a new one when a client pays you.',
  ],
  [
    '/c/:companyId/billable-costs',
    'Costs you spent for a client that you can add to their next invoice, so you get paid back.',
  ],
  [
    '/c/:companyId/netting/new',
    'When someone is both your supplier and your client, cancel what you owe each other so only the difference is paid.',
  ],
  [
    '/c/:companyId/netting/:nettingId/edit',
    'Change how much you owe each other is being cancelled out.',
  ],
  [
    '/c/:companyId/netting/:nettingId',
    'One record of cancelling out what you and a contact owed each other.',
  ],
  [
    '/c/:companyId/netting',
    'Cancel out what you owe a contact against what they owe you, so only the difference is paid.',
  ],

  // Expenses and staff money
  [
    '/c/:companyId/expenses/:expenseId',
    'One office expense, with its receipt photo and approval status.',
  ],
  [
    '/c/:companyId/expenses',
    'Small office costs like fuel, tea and stationery. Add one each time you spend.',
  ],
  [
    '/c/:companyId/expense-categories',
    'Kinds of expense, like Fuel or Travel. Each one is linked to the right account for you.',
  ],
  [
    '/c/:companyId/expense-policies',
    'Spending limits, for example the most someone can spend on a meal. The app warns when a limit is crossed.',
  ],
  ['/c/:companyId/tada-grades', 'Travel and daily allowance limits for each staff level.'],
  [
    '/c/:companyId/claims/new',
    'Ask to be paid back for money you spent on work from your own pocket. Add receipts.',
  ],
  ['/c/:companyId/claims/:claimId/edit', 'Change a claim for money you spent on work.'],
  [
    '/c/:companyId/claims/:claimId',
    'One staff claim for money spent on work, and where it is in approval.',
  ],
  ['/c/:companyId/claims', 'Staff requests to be paid back for money they spent on work.'],
  [
    '/c/:companyId/employee-advances/new',
    'Give money to a staff member in advance, for example for site purchases. They show receipts later.',
  ],
  [
    '/c/:companyId/employee-advances/:advanceId',
    'One advance given to a staff member, and how much they have shown receipts for.',
  ],
  [
    '/c/:companyId/employee-advances',
    'Money given to staff before they spend it. Track what they still need to account for.',
  ],
  ['/c/:companyId/reimbursements/new', 'Pay a staff member back for approved claims.'],
  [
    '/c/:companyId/reimbursements/:reimbursementId',
    'One payment to a staff member for their approved claims.',
  ],
  ['/c/:companyId/reimbursements', 'Payments made to staff to pay them back for work spending.'],
  [
    '/c/:companyId/petty-cash/:fundId',
    'One cash box: money put in, money spent and what should be left.',
  ],
  [
    '/c/:companyId/petty-cash',
    'Small cash kept at the office or site for daily spending. Top it up and record what is spent.',
  ],

  // Banking and vouchers
  [
    '/c/:companyId/banking/cheques',
    'Cheques you gave or received that have not cleared the bank yet.',
  ],
  [
    '/c/:companyId/banking/:accountId/reconcile',
    'Tick each entry that also appears on your bank statement, so your records match the bank.',
  ],
  ['/c/:companyId/banking/:accountId', 'All money in and out of one bank or cash account.'],
  [
    '/c/:companyId/banking',
    'Your bank and cash accounts with their balances. Add a new account here.',
  ],
  ['/c/:companyId/cash-position', 'How much money this company has in bank and cash today.'],
  [
    '/c/:companyId/vouchers/:voucherId',
    'One voucher (a record of money moving) and the accounts it changed.',
  ],
  [
    '/c/:companyId/vouchers',
    'Every money movement: payments, receipts, transfers and adjustments. Use it to look things up.',
  ],
  [
    '/c/:companyId/voucher-numbering',
    'How bill, invoice and voucher numbers are made, like INV-001. Change the starting text or number.',
  ],

  // Reports
  [
    '/c/:companyId/ageing',
    'Who owes you and whom you owe, grouped by how many days late. Chase the oldest first.',
  ],
  [
    '/c/:companyId/profit-and-loss',
    'Money earned minus money spent for a period. A positive number means you made a profit.',
  ],
  [
    '/c/:companyId/balance-sheet',
    'What the company owns and owes on a date. Your accountant uses this for year-end.',
  ],
  ['/c/:companyId/cash-flow', 'Where your cash came from and where it went during a period.'],
  [
    '/c/:companyId/project-reports',
    'Profit or loss for each project, so you can see which jobs make money.',
  ],
  [
    '/c/:companyId/expense-reports',
    'Totals of office and staff spending by category, person or project.',
  ],
  [
    '/c/:companyId/tax-reports',
    'GST totals for filing returns. Share these with your tax filer each month.',
  ],
  [
    '/c/:companyId/tds',
    'TDS is income tax you cut from some payments and pay to the Government. This page shows what you cut and still need to pay.',
  ],
  [
    '/c/:companyId/trial-balance',
    'A check list of every account’s balance. Your accountant uses it to make sure the books add up.',
  ],
  [
    '/c/:companyId/general-ledger',
    'Every entry in every account, line by line. Useful when you need to trace a number.',
  ],

  // Settings
  ['/c/:companyId/ledgers/:ledgerId', 'All entries in one account and its running balance.'],
  [
    '/c/:companyId/ledgers',
    'The list of accounts where money is recorded, like Cement Purchases or Rent. Starter accounts are already added.',
  ],
  ['/c/:companyId/chart', 'The list of accounts where money is recorded, grouped by type.'],
  [
    '/c/:companyId/tax-codes',
    'GST rates you use, like 5%, 18% or No GST. These are already set up; change only if a rate changes.',
  ],
  [
    '/c/:companyId/dimensions',
    'Extra labels, like site or department, to sort your spending in reports.',
  ],
  [
    '/c/:companyId/financial-years',
    'Your accounting years (usually April to March). Lock a year when it is finished so nothing changes by mistake.',
  ],
  [
    '/c/:companyId/period-close',
    'Close a month or year when it is finished, so old entries cannot be changed by mistake.',
  ],
  [
    '/c/:companyId/opening-balances',
    'Starting amounts for each account on the day you began using this app.',
  ],
  [
    '/c/:companyId/import',
    'Bring in data from a spreadsheet, such as contacts or opening balances.',
  ],
  [
    '/c/:companyId/migration',
    'Move your records from Tally, Excel or other software into this app.',
  ],
  [
    '/c/:companyId/document-templates',
    'How printed invoices and bills look: logo, address and footer text.',
  ],
];

/** Entry forms that already show their own `?` tip beside the title. */
const FORMS_WITH_OWN_TIP = [
  '/c/:companyId/bills/new',
  '/c/:companyId/bills/:id/edit',
  '/c/:companyId/invoices/new',
  '/c/:companyId/invoices/:id/edit',
  '/c/:companyId/expenses/new',
  '/c/:companyId/expenses/:id/edit',
  '/c/:companyId/vouchers/new',
  '/c/:companyId/vouchers/:id/edit',
  '/c/:companyId/payments/new',
  '/c/:companyId/receipts/new',
];

/** Returns plain-English help for the current path, or null if the page has none. */
export function pageHelpFor(pathname: string): string | null {
  if (FORMS_WITH_OWN_TIP.some((path) => matchPath({ path, end: true }, pathname))) return null;
  for (const [pattern, text] of PAGE_HELP) {
    if (matchPath({ path: pattern, end: true }, pathname)) return text;
  }
  return null;
}
