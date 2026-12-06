import type { APIRequestContext, Page } from '@playwright/test';
import type { Company } from '@ledgerworks/domain';
import { expect, test } from '../fixtures';
import { createCompanyViaApi, grantCompany, randomDigits } from '../support/companies';
import { createUser, DEPLOY_URL, type TestUser } from '../support/deployment';
import {
  openCompanyCard,
  openHome,
  openSideNavItem,
  signInUi as signIn,
} from '../support/ui';

async function openCompanyLedgers(page: Page, company: Company) {
  await openCompanyCard(page, company);
  const route = `/c/${company.id}/ledgers`;
  // The desktop build uses hash routing; the web app uses paths.
  if (page.url().includes('#/')) {
    await page.evaluate((hash) => {
      window.location.hash = hash;
    }, route);
  } else {
    await page.goto(route);
  }
  await expect(page.getByRole('heading', { level: 1, name: 'All Accounts' })).toBeVisible();
}

async function createLedgerViaApi(api: APIRequestContext, company: Company, name: string) {
  const response = await api.post(`/api/c/${company.id}/ledgers`, {
    data: { name, nature: 'asset' },
  });
  expect(response.status(), await response.text()).toBe(201);
}

const switcher = (page: Page) => page.getByRole('combobox', { name: 'Current company' });
const sideNav = (page: Page) => page.getByRole('navigation', { name: 'Side navigation' });
const ledgerGrid = (page: Page) => page.getByRole('grid', { name: 'Ledgers' });

async function switchTo(page: Page, company: Company) {
  await switcher(page).click();
  await page.getByRole('option', { name: company.legalName }).click();
  await expect(switcher(page)).toHaveText(company.legalName);
}

test.describe('F0.13 App navigation and company switcher', () => {
  let owner: TestUser;
  let alpha: Company;
  let beta: Company;
  let alphaLedger: string;
  let betaLedger: string;

  test.beforeAll(async ({ playwright }) => {
    owner = createUser('nav-owner', { owner: true });
    const api = await playwright.request.newContext({
      baseURL: DEPLOY_URL,
      ignoreHTTPSErrors: true,
    });
    await api.post('/api/auth/login', { data: { email: owner.email, password: owner.password } });
    alpha = await createCompanyViaApi(api, 'Nav Alpha');
    beta = await createCompanyViaApi(api, 'Nav Beta');
    alphaLedger = `Alpha site cash ${randomDigits(5)}`;
    betaLedger = `Beta bank account ${randomDigits(5)}`;
    await createLedgerViaApi(api, alpha, alphaLedger);
    await createLedgerViaApi(api, beta, betaLedger);
    await api.dispose();
  });

  test('a user with two companies switches between them and the data changes', async ({
    appPage,
  }) => {
    const user = createUser('nav-two');
    grantCompany(user.email, alpha.code, 'accountant');
    grantCompany(user.email, beta.code, 'accountant');
    await signIn(appPage, user);
    await openCompanyLedgers(appPage, alpha);

    await expect(switcher(appPage)).toHaveText(alpha.legalName);
    await expect(appPage.getByLabel('Your role')).toHaveText('Accountant');
    await expect(ledgerGrid(appPage)).toContainText(alphaLedger);
    await expect(ledgerGrid(appPage)).not.toContainText(betaLedger);

    // Only the companies the user is assigned to are offered.
    await switcher(appPage).click();
    await expect(appPage.getByRole('option')).toHaveText([alpha.legalName, beta.legalName]);
    await appPage.keyboard.press('Escape');

    await switchTo(appPage, beta);
    await expect(appPage.getByRole('heading', { level: 1, name: 'All Accounts' })).toBeVisible();
    await expect(appPage.getByLabel('Your role')).toHaveText('Accountant');
    await expect(ledgerGrid(appPage)).toContainText(betaLedger);
    await expect(ledgerGrid(appPage)).not.toContainText(alphaLedger);
    await expect(sideNav(appPage)).toContainText(beta.legalName);

    // Switching keeps the user in the same section.
    await openSideNavItem(appPage, 'Workspace', 'Projects');
    await expect(appPage.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible();
    await switchTo(appPage, alpha);
    await expect(appPage.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible();
    await expect(appPage.getByLabel('Your role')).toHaveText('Accountant');
    await expect(sideNav(appPage)).toContainText(alpha.legalName);
  });

  test('a user with one company sees the company but no switcher', async ({ appPage }) => {
    const user = createUser('nav-one');
    grantCompany(user.email, alpha.code, 'accountant');
    await signIn(appPage, user);
    await openCompanyCard(appPage, alpha);

    await expect(appPage.getByLabel('Current company')).toHaveText(alpha.legalName);
    await expect(switcher(appPage)).toHaveCount(0);

    // The current company stays visible on every page inside it.
    await openSideNavItem(appPage, 'Workspace', 'Projects');
    await expect(appPage.getByRole('heading', { level: 1, name: 'Projects' })).toBeVisible();
    await expect(appPage.getByLabel('Current company')).toHaveText(alpha.legalName);
  });

  test('side navigation shows only what the user may open', async ({ appPage }) => {
    const member = createUser('nav-member');
    grantCompany(member.email, alpha.code, 'accountant');
    await signIn(appPage, member);
    await openHome(appPage);
    const group = sideNav(appPage).getByRole('list', { name: 'Group' });
    for (const label of ['Home', 'Security settings', 'Help centre']) {
      await expect(group.getByRole('link', { name: label, exact: true })).toBeVisible();
    }

    await openCompanyCard(appPage, alpha);
    await expect(sideNav(appPage).getByRole('list', { name: 'Workspace' }).getByRole('link')).toHaveText([
      'Overview',
      'Projects',
      'Approvals',
      'Contacts',
    ]);
    await expect(
      sideNav(appPage).getByRole('list', { name: 'Daily Operations' }).getByRole('link'),
    ).toHaveText(['Purchases', 'Sales', 'Expenses', 'Banking', 'Money In / Out & Journals']);
    // Accountants administer the company in the two-role model.
    await expect(sideNav(appPage).getByRole('button', { name: 'Settings & Setup' })).toBeVisible();
    await openSideNavItem(appPage, 'Group', 'Security settings');
    await expect(appPage.getByRole('heading', { level: 1, name: 'Security' })).toBeVisible();
    // Outside a company there is no current company to show.
    await expect(appPage.getByLabel('Current company')).toHaveCount(0);
  });

  test('the owner sees group administration in the side navigation', async ({ appPage }) => {
    await signIn(appPage, owner);
    const group = sideNav(appPage).getByRole('list', { name: 'Group' });
    for (const label of ['Home', 'Companies', 'Users', 'Devices', 'Security settings']) {
      await expect(group.getByRole('link', { name: label, exact: true })).toBeVisible();
    }
    await group.getByRole('link', { name: 'Devices' }).click();
    await expect(appPage.getByRole('heading', { level: 1, name: 'Devices' })).toBeVisible();
    await expect(group.getByRole('link', { name: 'Devices' })).toHaveClass(/Mui-selected/);
  });
});
