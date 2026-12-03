/**
 * Plain-English help text shown under form fields and in `?` tips.
 *
 * Writing rules: short sentences, everyday words, no unexplained short forms.
 * If a tax or accounting word must appear, say what it means in the same sentence.
 */
export const PLAIN_HELP = {
  // Page-level tips
  billPage:
    'Use this when a supplier sends you a bill for goods or work. Saving it records how much you owe them. You pay it later from Payments.',
  invoicePage:
    'Use this to bill your client for work done. Saving it records how much the client owes you. Record their payment later in Money Received.',
  expensePage:
    'Use this for small office costs like tea, fuel, stationery or travel. Attach a photo of the receipt if you have one.',
  paymentPage:
    'Use this when you pay money to a supplier. Choose the bills you are paying so they show as paid.',
  receiptPage:
    'Use this when a client pays you. Choose the invoices they are paying so they show as paid.',
  voucherPage:
    'A voucher records money moving. For a payment, choose where the money came from and what it was for. The app does the accounting entries for you. Pick Journal only if your accountant asks for it.',

  // Common fields
  supplier: 'The person or company who sent you this bill.',
  client: 'The person or company you are billing.',
  billDate: 'The date printed on the supplier’s bill.',
  invoiceDate: 'The date you are issuing this invoice.',
  dueDate: 'The last date by which this should be paid.',
  narration: 'A short note about what this is for. It helps you find it later.',
  project: 'The building job or site this money belongs to.',
  amount: 'The total amount in rupees.',
  paymentDate: 'The date the money actually left your account.',
  receiptDate: 'The date the money actually reached your account.',
  paymentMode: 'How the money was paid: cash, cheque, bank transfer or UPI.',
  reference: 'Optional. A cheque number, UTR or any number that helps you match this later.',

  // Vouchers
  voucherType:
    'Payment = money going out. Receipt = money coming in. Transfer = moving money between your own bank or cash accounts. Journal = adjustments (for accountants).',
  voucherDate: 'The date the money actually moved.',

  // Expenses
  expenseDate: 'The date you spent the money.',
  expenseCategory:
    'What kind of cost this is, like Fuel or Stationery. It fills in the right account for you.',
  expenseLedger: 'The account this cost is recorded under. Usually filled in from the Category.',
  taxCode: 'The GST rate on the receipt. Choose "No GST" if the receipt shows no GST.',
  department: 'Optional. The team or office that spent this money.',
  costCategory: 'What type of project cost this is, such as material, labour or equipment.',

  // GST / tax / deductions (explained in plain words)
  gstSection:
    'GST is the tax shown on the bill. If the seller is in your state, it is split into two parts (CGST + SGST). If they are in another state, it is one tax (IGST). The app works this out from the state you pick. Leave "Claimable GST" ticked unless your accountant says this GST cannot be claimed back (for example, food or personal use).',
  invoiceGstSection:
    'This is filled in from your client’s state. If they are in your state, GST is split into two parts (CGST + SGST). If they are in another state, it is one tax (IGST). You usually do not need to change anything here.',
  expenseGstSection:
    'Fill this only if the receipt shows a GST number. It lets you claim back the GST you paid.',
  tdsSection:
    'TDS is income tax you must cut from some payments (like to contractors or professionals) and pay to the Government for them. Pick the type of work and the app works out the amount. Choose "No TDS" if it does not apply.',
  retentionSection:
    'Retention is money you keep back from the supplier until the work is checked and found OK. Deductions are amounts you take back, such as an advance you already paid.',
  invoiceRetentionSection:
    'Retention is a part of the bill your client keeps back until the work is checked and found OK. Enter the percentage and the date they will pay it.',
} as const;
