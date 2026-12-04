import { TOTP } from 'otpauth';
import { expect, test } from '../fixtures';
import { randomDigits } from '../support/companies';
import { startGuideRecording } from './guide-recorder';
import {
  createGuideUser,
  openGuideRoute,
  quickSignIn,
  seedGuideFixtures,
  uniqueGstin,
} from './guide-seed';

function generateTotp(secretBase32: string): string {
  return new TOTP({ secret: secretBase32, digits: 6, period: 30 }).generate();
}

test.describe('User Guides 01-04: Getting Started, Company Setup, Team & Contacts', () => {
  test.skip(({ target }) => target !== 'web', 'Recorded in headed web project.');
  test.describe.configure({ timeout: 360_000 });

  test('Guide 01: Signing In & Securing Your Account with Two-Step Verification', async ({
    playwright,
  }) => {
    const owner = createGuideUser('g01.owner', 'Rajesh Kulkarni', { owner: true });
    const guide = await startGuideRecording(playwright, {
      id: 'g01-signin-mfa',
      number: 1,
      title: 'Signing In & Securing Your Account with Two-Step Verification',
      category: 'Getting Started',
      role: 'Owner / Team Member',
      companyName: 'Kaveri InfraBuild Projects Pvt. Ltd.',
      routes: ['/', '/home', '/security'],
    });
    const { page } = guide;

    try {
      await guide.section(
        'Step 1 · Sign In',
        'Every SAAMS Accountings session begins with your registered company email and password.',
      );

      await guide.explainAndFill(page.getByLabel('Email'), owner.email, {
        label: 'Email',
        why: 'Your unique company login email identifies your role, permissions, and audit trail.',
        narration:
          'Click the Email box and enter your work email. Every voucher or bill you create is stamped with this identity in the audit log.',
      });

      await guide.explainAndFill(page.getByLabel('Password'), owner.password, {
        label: 'Password',
        why: 'Keep at least 12 characters so construction financials and approvals stay protected.',
        narration:
          'Next, type your account password carefully. Keep passwords strong because financial ledgers and approvals depend on them.',
        slowType: false,
      });

      await guide.explainAndClick(page.getByRole('button', { name: 'Sign in' }), {
        label: 'Sign in',
        why: 'Authenticates your browser session with an encrypted cookie.',
        narration: 'Now click Sign in to open your personalized Home dashboard.',
      });

      await expect(page.getByRole('heading', { level: 1, name: /Welcome/ })).toBeVisible();

      await guide.section(
        'Step 2 · Security Settings',
        'Owners and Accountants should turn on two-step verification so a password alone is never enough.',
      );

      await guide.explainAndClick(page.getByRole('button', { name: 'Security settings' }), {
        label: 'Security settings',
        why: 'Opens password management, authenticator MFA, and recovery backup codes.',
        narration: 'Click Security settings from your Home screen to set up authenticator protection.',
      });

      await expect(page.getByRole('heading', { level: 1, name: 'Security' })).toBeVisible();

      await guide.explainAndClick(page.getByRole('button', { name: 'Set up two-step verification' }), {
        label: 'Set up two-step verification',
        why: 'Generates a unique 32-character QR secret for Google Authenticator or Authy.',
        narration:
          'Click Set up two-step verification. Scan the QR code with your phone authenticator app, or copy the setup key.',
      });

      await expect(page.getByRole('img', { name: 'QR code for your authenticator app' })).toBeVisible();
      const secret = (await page.getByLabel('Setup key').textContent())!.trim();

      await guide.explainAndFill(page.getByLabel(/^6-digit code/), generateTotp(secret), {
        label: '6-digit verification code',
        why: 'Confirms your phone authenticator clock matches the server before locking MFA on.',
        narration:
          'Enter the current six-digit code shown inside your authenticator app to verify pairing.',
      });

      await guide.explainAndClick(page.getByRole('button', { name: 'Turn on' }), {
        label: 'Turn on two-step verification',
        why: 'Activates MFA and issues 10 single-use recovery codes for emergencies.',
        narration: 'Click Turn on. The system now generates ten single-use recovery codes.',
      });

      await guide.highlightRegion(page.getByRole('list', { name: 'Recovery codes' }), {
        label: '10 Emergency Recovery Codes',
        why: 'Store these offline in a safe place in case you lose or replace your phone.',
        narration:
          'Save all ten recovery codes in a safe folder. Each code works once if your phone is ever unavailable.',
      });

      await guide.explainAndClick(page.getByRole('button', { name: 'I have saved my recovery codes' }), {
        label: 'I have saved my recovery codes',
        why: 'Completes MFA activation and returns your Security status badge to On.',
        narration:
          'Once stored safely, click I have saved my recovery codes. Two-step verification is now active.',
      });

      await expect(page.getByText('On', { exact: true })).toBeVisible();
    } finally {
      await guide.finish();
    }
  });

  test('Guide 02: First-Time Company Setup, Overview & Simple Sidebar', async ({ playwright }) => {
    const owner = createGuideUser('g02.owner', 'Rajesh Kulkarni', { owner: true });
    const guide = await startGuideRecording(playwright, {
      id: 'g02-company-setup-navigation',
      number: 2,
      title: 'First-Time Company Setup, Overview & Simple Sidebar',
      category: 'Getting Started',
      role: 'Owner',
      companyName: 'Kaveri InfraBuild Projects Pvt. Ltd.',
      routes: ['/companies', '/companies/new', '/c/:id/overview', '/help'],
    });
    const { page } = guide;

    const code = `KIP${randomDigits(4)}`;
    const { pan, gstin } = uniqueGstin('27');

    try {
      await quickSignIn(page, owner);

      await guide.section(
        'Step 1 · Open Companies & New Form',
        'Let us register our Indian construction company so GST slabs, TDS sections, and Chart of Accounts are seeded automatically.',
      );

      await guide.explainAndClick(
        page
          .getByRole('button', { name: 'Companies' })
          .or(page.getByRole('link', { name: 'Companies' }))
          .first(),
        {
          label: 'Companies menu button',
          why: 'Shows every construction company entity managed under your Owner group.',
          narration: 'Click Companies to view or register your legal entities.',
        },
      );

      await guide.explainAndClick(page.getByRole('button', { name: 'New company' }), {
        label: 'New company',
        why: 'Starts a new company with pre-built Indian construction accounts, GST, TDS, and FY.',
        narration: 'Click New company to open the company registration form.',
      });

      await guide.section(
        'Step 2 · Fill Legal & Tax Details',
        'Now we fill each field carefully so bills, RA invoices, and GST returns print accurate legal details.',
      );

      await guide.explainAndFill(page.getByLabel(/^Company code/), code, {
        label: 'Company code',
        why: 'Short prefix printed on vouchers and invoice numbers, for example KIP0412/JV/0001.',
        narration:
          'Enter a short Company code. This prefix automatically stamps every voucher and invoice number.',
      });

      await guide.explainAndFill(
        page.getByLabel(/^Legal name/),
        'Kaveri InfraBuild Projects Pvt. Ltd.',
        {
          label: 'Legal name',
          why: 'Official registered name appearing at the top of tax invoices and Balance Sheet.',
          narration:
            'Enter the full registered Legal name, Kaveri InfraBuild Projects Private Limited, exactly as on PAN and GST certificates.',
        },
      );

      await guide.explainAndFill(page.getByLabel('Address line 1'), '402, Trade Centre, BKC', {
        label: 'Address line 1',
        why: 'Printed on all outward client RA bills and supplier purchase orders.',
        narration: 'Enter the registered office street address for tax invoices.',
      });

      await guide.explainAndFill(page.getByLabel(/^City/), 'Mumbai', {
        label: 'City',
        why: 'Shown on letterheads and branch reports.',
        narration: 'Enter the office city, Mumbai.',
      });

      await guide.explainAndSelect(
        page.getByRole('combobox', { name: /^State/ }),
        page.getByRole('option', { name: /Maharashtra/i }),
        {
          label: 'State (Place of Supply)',
          valueDisplay: '27 - Maharashtra',
          why: 'Determines CGST plus SGST vs IGST automatically on every purchase and sales bill.',
          narration:
            'Choose Maharashtra as your registered State. This home state code 27 decides CGST plus SGST versus IGST automatically.',
        },
      );

      await guide.explainAndFill(page.getByLabel(/^PIN code/), '400051', {
        label: 'PIN code',
        why: 'Required 6-digit Indian postal code for statutory headers and e-invoice readiness.',
        narration: 'Enter the six-digit PIN code 400051.',
      });

      await guide.explainAndFill(page.getByLabel('PAN', { exact: true }), pan, {
        label: 'PAN',
        why: '10-character Corporate PAN used to verify TDS filings and GSTIN middle digits.',
        narration: 'Enter the company ten-character PAN for TDS and compliance checks.',
      });

      await guide.explainAndFill(page.getByLabel('GSTIN', { exact: true }), gstin, {
        label: 'GSTIN',
        why: '15-character GST number printed on RA invoices and matched against GST returns.',
        narration:
          'Enter the verified 15-character Maharashtra GSTIN so client invoices carry valid tax registration.',
      });

      await guide.explainAndClick(page.getByRole('button', { name: 'Create company' }), {
        label: 'Create company',
        why: 'Saves the company and seeds Chart of Accounts, GST slabs, TDS sections, and current FY.',
        narration:
          'Click Create company. SAAMS Accountings creates your starter Indian construction Chart of Accounts automatically.',
      });

      await expect(page.getByRole('button', { name: 'Open company overview' }).first()).toBeVisible();

      await guide.section(
        'Step 3 · Overview, Simple Sidebar & Help',
        'Let us open Company Overview and see how beginners simplify the sidebar menu.',
      );

      await guide.explainAndClick(page.getByRole('button', { name: 'Open company overview' }).first(), {
        label: 'Open company overview',
        why: 'Opens the main daily command centre showing cash, receivables, payables, and quick links.',
        narration: 'Click Open company overview to enter the company workspace.',
      });

      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

      await guide.explainAndClick(page.getByLabel('Simple sidebar'), {
        label: 'Simple sidebar toggle',
        why: 'Hides advanced settings and multi-company items so beginners focus only on daily work.',
        narration:
          'Turn on Simple sidebar whenever you want a focused everyday menu with just Projects, Purchases, Sales, Banking, and Reports.',
      });

      await guide.explainAndFill(page.getByLabel('Filter menu'), 'Purchase', {
        label: 'Filter menu search box',
        why: 'Lets you jump straight to any screen without hunting through submenus.',
        narration: 'Type any keyword into Filter menu—like Purchase—to find screens in one second.',
      });
      await page.getByLabel('Filter menu').fill('');
      await guide.explainAndClick(page.getByLabel('Simple sidebar'), {
        label: 'Restore full sidebar',
        why: 'Switches back to full view when Owner or Admin settings are needed.',
        narration: 'Click Simple sidebar again to restore the complete menu.',
      });
    } finally {
      await guide.finish();
    }
  });

  test('Guide 03: Inviting Team Members, Roles & Registered Devices', async ({ playwright }) => {
    const fx = await seedGuideFixtures(playwright, 'g03users');
    const guide = await startGuideRecording(playwright, {
      id: 'g03-users-roles-devices',
      number: 3,
      title: 'Inviting Team Members, Managing Roles & Checking Registered Devices',
      category: 'Getting Started',
      role: 'Owner',
      companyName: fx.company.legalName,
      routes: ['/users', '/devices'],
    });
    const { page } = guide;

    try {
      await quickSignIn(page, fx.owner);

      await guide.section(
        'Step 1 · Open Team & Users',
        'Keep every accountant on their own login instead of sharing one password so approvals and audit logs stay trustworthy.',
      );

      await guide.explainAndClick(page.getByRole('link', { name: 'Users' }), {
        label: 'Users menu link',
        why: 'Lists all invited staff, their roles per company, and invite status.',
        narration: 'Click Users in the Group sidebar section.',
      });

      await guide.explainAndClick(page.getByRole('button', { name: 'Invite user' }), {
        label: 'Invite user',
        why: 'Sends an email invitation link so the staff member sets their own password.',
        narration: 'Click Invite user to add our site accountant.',
      });

      await guide.section(
        'Step 2 · Assign Company & Role',
        'Choose the exact company and role so duties like data entry and final approval stay separated.',
      );

      const dlg = page.getByRole('dialog', { name: 'Invite user' });
      await guide.explainAndFill(dlg.getByLabel(/^Full name/), 'Sneha Kulkarni', {
        label: 'Full name',
        why: 'Displayed in audit trails, approval logs, and petty cash custodians.',
        narration: 'Enter the staff member’s full name, Sneha Kulkarni.',
      });

      await guide.explainAndFill(
        dlg.getByLabel(/^Email/),
        `sneha.acct.${randomDigits(4)}@kaveriinfra.in`,
        {
          label: 'Work email',
          why: 'Receives the secure password-setup invitation link.',
          narration: 'Enter Sneha’s official work email address.',
        },
      );

      await guide.explainAndSelect(
        dlg.getByRole('combobox', { name: /^Company/ }),
        page.getByRole('option', { name: new RegExp(fx.company.code) }),
        {
          label: 'Company assignment',
          valueDisplay: `${fx.company.legalName}`,
          why: 'Restricts this staff member strictly to the selected construction company.',
          narration: 'Select Kaveri InfraBuild so this user only sees this company’s books.',
        },
      );

      await guide.explainAndSelect(
        dlg.getByRole('combobox', { name: /^Role/ }),
        page.getByRole('option', { name: /Accountant/i }).first(),
        {
          label: 'Role',
          valueDisplay: 'Accountant',
          why: 'Accountants can enter and post vouchers but cannot approve their own bills above Owner policy.',
          narration:
            'Choose Accountant. Accountants manage daily billing and books while Owner approvals remain protected.',
        },
      );

      await guide.explainAndClick(dlg.getByRole('button', { name: 'Send invitation' }), {
        label: 'Send invitation',
        why: 'Queues the one-time invite link valid for 48 hours.',
        narration: 'Click Send invitation to invite Sneha onto the team.',
      });

      await expect(dlg).toHaveCount(0);

      await guide.section(
        'Step 3 · Review Registered Devices',
        'Owners monitor desktop and site devices from the Devices screen and can revoke lost laptops immediately.',
      );

      await openGuideRoute(page, '/devices');
      await guide.highlightRegion(page.getByRole('main'), {
        label: 'Registered Devices Console',
        why: 'Lets the Owner approve or revoke any Desktop app installation syncing offline.',
        narration:
          'On the Devices screen, you can approve new site computers or immediately revoke access if a laptop is lost.',
      });
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await guide.finish();
    }
  });

  test('Guide 04: Adding Suppliers, Clients, Subcontractors & Employees', async ({
    playwright,
  }) => {
    const fx = await seedGuideFixtures(playwright, 'g04parties');
    const guide = await startGuideRecording(playwright, {
      id: 'g04-contacts-parties',
      number: 4,
      title: 'Adding Suppliers, Clients, Subcontractors & Employees',
      category: 'Getting Started',
      role: 'Accountant',
      companyName: fx.company.legalName,
      routes: ['/c/:id/parties', '/c/:id/parties/new', '/c/:id/parties/:partyId'],
    });
    const { page } = guide;
    const gst = uniqueGstin('27');

    try {
      await quickSignIn(page, fx.accountant);
      await openGuideRoute(page, `/c/${fx.company.id}/parties`);

      await guide.section(
        'Step 1 · Open Contacts Register',
        'Every vendor, client, subcontractor, and employee sits cleanly in one unified Contacts register.',
      );

      await guide.explainAndClick(page.getByRole('button', { name: 'New contact' }), {
        label: 'New contact',
        why: 'Creates a supplier, customer, subcontractor, or employee master record.',
        narration: 'Click New contact to add a new steel supplier to our company master.',
      });

      await guide.section(
        'Step 2 · Fill Identity & Type',
        'Contact code, name, and type keep your supplier payables and client receivables properly organized.',
      );

      await guide.explainAndFill(page.getByLabel(/^Contact code/), `SUP-JSW-${randomDigits(3)}`, {
        label: 'Contact code',
        why: 'Short lookup code shown before names in dropdowns and ageing tables.',
        narration: 'Enter a clear Contact code like SUP-JSW for quick dropdown searching.',
      });

      await guide.explainAndFill(page.getByLabel(/^Contact name/), 'JSW Neo Steel Suppliers LLP', {
        label: 'Contact name',
        why: 'Full business name printed on cheques, payment advices, and TDS certificates.',
        narration: 'Enter the exact supplier name, JSW Neo Steel Suppliers LLP.',
      });

      await guide.explainAndSelect(
        page.getByRole('combobox', { name: /^Contact type/ }),
        page.getByRole('option', { name: 'Supplier' }),
        {
          label: 'Contact type',
          valueDisplay: 'Supplier',
          why: 'Places this party under Purchase Bills, Supplier Payments, and Accounts Payable ageing.',
          narration: 'Keep Contact type set to Supplier so their bills track under Payables.',
        },
      );

      await guide.section(
        'Step 3 · Contact, State, GST & TDS',
        'Filling state code and default TDS once saves data-entry effort on every single future bill.',
      );

      await guide.explainAndFill(page.getByLabel('Contact person'), 'Mahesh Deshpande', {
        label: 'Contact person',
        why: 'Direct billing point of contact for payment follow-ups.',
        narration: 'Add the supplier’s billing coordinator, Mahesh Deshpande.',
      });

      await guide.explainAndFill(page.getByLabel('Phone'), '9820554433', {
        label: 'Phone',
        why: 'Allows accounts staff to call quickly about invoice mismatches.',
        narration: 'Enter their accounts phone number.',
      });

      await guide.explainAndSelect(
        page.getByRole('combobox', { name: /^State/ }),
        page.getByRole('option', { name: /Maharashtra/i }),
        {
          label: 'State (Place of Supply)',
          valueDisplay: '27 - Maharashtra',
          why: 'Auto-calculates intra-state CGST/SGST vs inter-state IGST on every bill.',
          narration: 'Select Maharashtra so the software picks CGST plus SGST automatically.',
        },
      );

      await guide.explainAndFill(page.getByLabel('PAN', { exact: true }), gst.pan, {
        label: 'PAN',
        why: 'Used to check TDS rate compliance under Section 194C/194J.',
        narration: 'Enter the supplier’s PAN for accurate Form 26Q TDS reporting.',
      });

      await guide.explainAndFill(page.getByLabel('GSTIN', { exact: true }), gst.gstin, {
        label: 'GSTIN',
        why: 'Matches supplier invoices with GSTR-2B input tax credit.',
        narration: 'Enter the supplier GSTIN so Input GST credit is claimable cleanly.',
      });

      await guide.explainAndSelect(
        page.getByRole('combobox', { name: /^Default TDS section/ }),
        page.getByRole('option', { name: /194C/i }).first(),
        {
          label: 'Default TDS section',
          valueDisplay: '194C (Contractors)',
          why: 'Pre-selects the statutory TDS deduction section whenever a bill is entered for this vendor.',
          narration: 'Select Section 194C so TDS is suggested automatically on every bill.',
        },
      );

      await guide.explainAndFill(page.getByLabel(/^Payment terms \(days\)/), '30', {
        label: 'Payment terms (days)',
        why: 'Auto-calculates invoice Due Dates and overdue ageing buckets.',
        narration: 'Enter 30 payment days so bill due dates calculate automatically.',
      });

      await guide.explainAndClick(page.getByRole('button', { name: 'Create party' }), {
        label: 'Create party',
        why: 'Saves the supplier and opens their dedicated Party Ledger view.',
        narration: 'Click Create party to save JSW Neo Steel Suppliers LLP and open their ledger.',
      });

      await expect(page.getByRole('heading', { level: 1, name: /JSW Neo Steel/ })).toBeVisible();

      await guide.highlightRegion(page.getByRole('region', { name: 'Party ledger' }), {
        label: 'Live Party Ledger Summary',
        why: 'Tracks Total Payable, Total Receivable, Advances, and every linked voucher on one page.',
        narration:
          'You now see the Party Ledger card. As bills and payments post, balances and documents appear right here.',
      });
    } finally {
      await fx.acctApi.dispose();
      await fx.ownerApi.dispose();
      await guide.finish();
    }
  });
});
