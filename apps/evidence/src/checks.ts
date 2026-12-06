// The proofs, written as Reclaim AI-session requests. Each proof is one AI verification session tied to a trade ID.
//
// What made SBI work (tested on real accounts, Dec 2026):
// - Start the agent on the page that holds the data (a deep link as the login URL). After sign-in YONO returns
//   there, and the agent reads that first page well. It does not navigate menus or fill forms (date pickers).
// - Exactly one required data point (the account number); everything else optional, so a partial read still
//   yields a proof instead of a failed session.
// - Ask for values "as shown" (one data point per table row) and let the attester parse and compute.

import { env } from './env.js';
import type { CheckId, CheckInfo } from './types.js';

export type { CheckId };

/** Days of history the 14-day minimum balance rule covers. */
export const STATEMENT_DAYS = 14;
/** Transactions rows `pass_sbi` copies. */
export const PASS_ROWS = 15;
/** Rows the UPI checks copy: the payment was just made, so it is near the top. */
export const UPI_ROWS = 5;
/** Rows of the Demo Bank Holds table `hold_demo` copies. */
export const HOLD_ROWS = 5;

/** YONO's savings account page. Its Transactions (default), Account Summary and Statements tabs share this URL. */
const SBI_ACCOUNT_URL = 'https://yonoretail.sbi.bank.in/home/landingPage/manageRelationship/transactionAccounts';
/** ICICI's login page. A deep link to /bank-account/view-statements showed no sign-in in the verification browser. */
const ICICI_LOGIN_URL = 'https://retailnetbanking.icici.bank.in/login-page';
/** Kotak net banking sign-in (netbanking.kotak.com redirects here): CRN or username, password, then OTP. */
const KOTAK_LOGIN_URL = 'https://netbanking.kotak.bank.in/knb2/';

export interface CheckInput {
  tradeId: string;
  amountInr: number;
  utr?: string;
  buyerName?: string;
  /** `pass_sbi`: the wallet the wallet-bound pass is signed for. Not used by any prompt. */
  buyerWallet?: string;
  /** `pass_sbi`: the seller the wallet pass is signed for. Not used by any prompt. */
  sellerWallet?: string;
}

export interface DataPoint {
  name: string;
  description: string;
  isOptional?: boolean;
  /** Email sessions: a DKIM-verified fact Reclaim fills itself instead of reading the body. */
  source?: 'email.sender' | 'email.recipient' | 'email.date' | 'email.signingDomain';
}

export interface CheckDef extends CheckInfo {
  prompt: (input: CheckInput) => string;
  dataPoints: DataPoint[];
  /** Pages the session starts on. Empty: none (email-only). */
  loginUrls: string[];
  /** Offer verification with an email from the brand. */
  email?: boolean;
  /** The request must carry `utr`. */
  needsUtr?: boolean;
}

const accountNumber: DataPoint = {
  name: 'account_number',
  description: 'Account number on the SAVINGS A/C card, as shown (masked is fine)',
  isOptional: false,
};

const rows = (count: number, table: string): DataPoint[] =>
  Array.from({ length: count }, (_, i) => ({
    name: `row_${i + 1}`,
    description: `Row ${i + 1} from the top of the ${table}: its date, description, amount and balance, as shown`,
    isOptional: true,
  }));

// Exact wording of the UPI prompts that passed on real SBI. Do not change.
const sbiTransactions = (what: string) =>
  `${what} After sign-in the ` +
  'SAVINGS A/C card opens on its "Transactions" tab, newest first. Copy what that page shows. Do not download anything.';

export const CHECKS: Record<CheckId, CheckDef> = {
  pass_sbi: {
    id: 'pass_sbi',
    name: 'Proof 1 · Buyer pass (SBI)',
    party: 'buyer',
    bank: 'SBI',
    status: 'working',
    description:
      'Account number, holder name and the lowest end-of-day balance over the last 14 days, from YONO SBI. ' +
      'Account age is signed as a risk factor (YONO shows no opening date).',
    uses: ['buyerName', 'buyerWallet', 'sellerWallet'],
    loginUrls: [SBI_ACCOUNT_URL],
    // Exact wording that passed on real SBI. Keep the home-page fallback: YONO doesn't always honour the deep link.
    prompt: () =>
      'Verify my SBI savings account on YONO SBI web. After sign-in, on the home page click "View Accounts" in the ' +
      'Savings account card (or open "Accounts", then "Transaction Accounts"). The SAVINGS A/C card opens on the ' +
      '"Transactions" tab, which lists transactions newest first. Copy what that page shows. If time allows, open ' +
      'the "Account Summary" tab. Do not download anything.',
    dataPoints: [
      accountNumber,
      { name: 'account_holder_name', description: 'Account holder name, as shown', isOptional: true },
      { name: 'account_opening_date', description: 'Account opening date on the Account Summary tab, as shown', isOptional: true },
      ...rows(PASS_ROWS, 'Transactions table'),
    ],
  },
  details_sbi: {
    id: 'details_sbi',
    name: 'Buyer account details (SBI)',
    party: 'buyer',
    bank: 'SBI',
    status: 'working',
    description: 'Holder name from the Account Summary tab. Tries an old statement row for account age (not yet read).',
    uses: ['buyerName'],
    loginUrls: [SBI_ACCOUNT_URL],
    prompt: () =>
      'Verify my SBI savings account on YONO SBI web. After sign-in the SAVINGS A/C card opens on its "Transactions" ' +
      'tab. Click the "Account Summary" tab on that same card and copy the holder name. Then click the "Statements" ' +
      'tab, choose a period that starts at least 7 months ago, view it on screen and copy the oldest transaction ' +
      'shown. Do not download or email anything.',
    dataPoints: [
      accountNumber,
      { name: 'account_holder_name', description: 'Account holder name, as shown on the page or the Account Summary tab', isOptional: true },
      { name: 'oldest_statement_date', description: 'Date of the oldest transaction shown on the Statements tab for that period, as shown', isOptional: true },
    ],
  },
  age_email_sbi: {
    id: 'age_email_sbi',
    name: 'Buyer account age from an old SBI email',
    party: 'buyer',
    bank: 'SBI',
    status: 'experimental',
    description:
      'A DKIM-signed SBI Quarterly Statement of Account email sent 6+ months ago. Gmail does not open in the ' +
      'verification browser yet.',
    uses: [],
    loginUrls: [],
    email: true,
    prompt: () =>
      'Verify my SBI savings account is at least 6 months old with a Quarterly Statement of Account (SOA) email ' +
      'that State Bank of India sent me before June 2026.',
    dataPoints: [
      { name: 'email_date', description: 'Date the SBI statement email was sent', source: 'email.date', isOptional: false },
      { name: 'signing_domain', description: 'Domain that signed the email (SBI)', source: 'email.signingDomain', isOptional: true },
      { name: 'sender', description: 'Sender address of the email (SBI)', source: 'email.sender', isOptional: true },
      { name: 'account_number', description: 'Account number in the email text, as shown (masked like XX1234 is fine)', isOptional: true },
    ],
  },
  upi_sent_sbi: {
    id: 'upi_sent_sbi',
    name: 'Proof 2 · UPI payment sent (buyer, SBI)',
    party: 'buyer',
    bank: 'SBI',
    status: 'working',
    description: "Finds the UPI debit in the buyer's newest SBI transactions, by UTR or by amount.",
    uses: ['utr'],
    loginUrls: [SBI_ACCOUNT_URL],
    prompt: ({ amountInr }) => sbiTransactions(`Verify a UPI payment of ₹${amountInr} I just sent from my SBI savings account on YONO SBI web.`),
    dataPoints: [accountNumber, ...rows(UPI_ROWS, 'Transactions table')],
  },
  upi_received_sbi: {
    id: 'upi_received_sbi',
    name: 'Proof 2 · UPI payment received (seller, SBI)',
    party: 'seller',
    bank: 'SBI',
    status: 'working',
    description: "Finds the UPI credit in the seller's newest SBI transactions, by UTR or by amount.",
    uses: ['utr'],
    loginUrls: [SBI_ACCOUNT_URL],
    prompt: ({ amountInr }) =>
      sbiTransactions(`Verify a UPI payment of ₹${amountInr} I just received into my SBI savings account on YONO SBI web.`),
    dataPoints: [accountNumber, ...rows(UPI_ROWS, 'Transactions table')],
  },
  upi_received_icici: {
    id: 'upi_received_icici',
    name: 'Proof 2 · UPI payment received (seller, ICICI)',
    party: 'seller',
    bank: 'ICICI',
    status: 'experimental',
    description: "Finds the UPI credit in the seller's ICICI statement. ICICI sign-in doesn't complete in the verification browser yet.",
    uses: ['utr'],
    loginUrls: [ICICI_LOGIN_URL],
    prompt: ({ amountInr }) =>
      `Verify a UPI payment of ₹${amountInr} I just received into my ICICI Bank savings account, using ICICI Bank ` +
      'internet banking. After sign-in, on the home page click the "View Statement" button; that page lists the ' +
      'savings account transactions, newest first. Copy what it shows. Do not download or email anything.',
    dataPoints: [
      { name: 'account_number', description: 'Savings account number, as shown (masked is fine)', isOptional: false },
      ...Array.from({ length: UPI_ROWS }, (_, i) => ({
        name: `row_${i + 1}`,
        description: `Row ${i + 1} from the top of the recent transactions or statement table: its date, particulars, deposit or withdrawal amount and balance, as shown`,
        isOptional: true,
      })),
    ],
  },
  upi_received_kotak: {
    id: 'upi_received_kotak',
    name: 'Proof 2 · UPI payment received (seller, Kotak)',
    party: 'seller',
    bank: 'KOTAK',
    status: 'experimental',
    description: "Finds the UPI credit in the seller's recent Kotak transactions, by UTR or by amount. Not yet passed on a real account.",
    uses: ['utr'],
    loginUrls: [KOTAK_LOGIN_URL],
    // Kotak's home page after sign-in (seen Dec 2026): "Your Recent Transactions", newest first, about 4 rows of
    // date | UPI/<sender, cut at 14 letters>/<bank>/<UTR>/... | amount. Money out shows "- ₹120.00" and a red arrow;
    // money in shows "₹1,000.00" with no sign. No balance column. "Your Accounts" below shows the account number.
    prompt: ({ amountInr }) =>
      `Verify a UPI payment of ₹${amountInr} I just received into my Kotak Mahindra Bank savings account, using Kotak ` +
      'net banking. After sign-in the home page shows "Your Recent Transactions", newest first, and below it "Your ' +
      'Accounts" with the savings account number. Copy what that page shows. Do not click anything else and do not ' +
      'download anything.',
    dataPoints: [
      { name: 'account_number', description: 'Savings Account number under "Your Accounts", as shown', isOptional: false },
      ...Array.from({ length: UPI_ROWS }, (_, i) => ({
        name: `row_${i + 1}`,
        description:
          `Row ${i + 1} of "Your Recent Transactions": its date, description and amount as shown, keeping the minus ` +
          'sign if there is one, then "Dr" if the amount has a minus sign (money out) or "Cr" if it has none (money in)',
        isOptional: true,
      })),
    ],
  },
  hold_demo: {
    id: 'hold_demo',
    name: 'Proof 3 · Hold on the seller account (Demo Bank)',
    party: 'seller',
    bank: 'DEMO',
    status: 'experimental',
    description:
      'An active hold naming the trade\'s UPI reference, read from the Holds table of the labelled Demo Bank test bank ' +
      '(apps/demo-bank). Real bank holds can\'t be tested without a real freeze.',
    uses: ['utr'],
    needsUtr: true,
    // The account page; Demo Bank sends a signed-out visitor to sign in and back here.
    loginUrls: env.demoBankUrl ? [`${env.demoBankUrl}/account`] : [],
    prompt: ({ utr }) =>
      `Verify a hold on my Demo Bank account that names UPI reference ${utr}. After sign-in the account page opens. ` +
      'Copy the account number and each row of the "Holds" table as shown, including its status. Do not click ' +
      'anything else.',
    dataPoints: [
      { name: 'account_number', description: 'Account number on the account page, as shown', isOptional: false },
      ...Array.from({ length: HOLD_ROWS }, (_, i) => ({
        name: `row_${i + 1}`,
        description: `Row ${i + 1} of the Holds table: its reference, UPI reference (UTR), amount, date placed and status, as shown`,
        isOptional: true,
      })),
    ],
  },
};

export const isCheckId = (id: string): id is CheckId => id in CHECKS;

/** The public view of a check, for `GET /v1/checks`. */
export const checkInfo = ({ id, name, party, bank, status, description, uses }: CheckDef): CheckInfo => ({
  id, name, party, bank, status, description, uses,
});
