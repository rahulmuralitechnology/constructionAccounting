import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

function loadEnv(envPath = path.resolve('.env')) {
  const raw = readFileSync(envPath, 'utf8');
  const env = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    env[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
  }
  return env;
}

async function collectScreenState(page) {
  return page.evaluate(() => {
    const h1 = document.querySelector('h1')?.textContent?.trim() ?? null;
    const h2s = [...document.querySelectorAll('h2')]
      .map((el) => el.textContent?.trim() ?? '')
      .filter(Boolean);
    const alerts = [...document.querySelectorAll('[role="alert"]')]
      .map((el) => el.textContent?.trim() ?? '')
      .filter(Boolean);
    const mainRoot =
      document.querySelector('main') ??
      document.querySelector('header')?.nextElementSibling ??
      document.body;
    const buttons = [...mainRoot.querySelectorAll('button, a[role="button"]')]
      .filter((el) => {
        if (el.closest('nav[aria-label="Side navigation"]')) return false;
        if (el.closest('header')) return false;
        const style = window.getComputedStyle(el);
        return style.display !== 'none' && style.visibility !== 'hidden';
      })
      .map((el) => (el.getAttribute('aria-label') || el.textContent || '').trim())
      .filter(Boolean);
    const roleChip =
      document.querySelector('[aria-label="Your role"]')?.textContent?.trim() ?? null;
    const gridRows = [...document.querySelectorAll('[role="grid"] [role="row"]')]
      .slice(1, 20)
      .map((r) => r.textContent?.replace(/\s+/g, ' ').trim() ?? '')
      .filter(Boolean);
    return {
      path: window.location.pathname + window.location.search,
      h1,
      h2s: [...new Set(h2s)].slice(0, 15),
      roleChip,
      alerts: [...new Set(alerts)],
      buttons: [...new Set(buttons)].slice(0, 40),
      gridSampleCount: gridRows.length,
    };
  });
}

async function main() {
  const env = loadEnv();
  if (env.DEMO_ENVIRONMENT !== 'staging') {
    throw new Error('Refusing to crawl: DEMO_ENVIRONMENT must be "staging".');
  }
  const baseURL = env.DEMO_APP_URL;
  if (!baseURL || !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(baseURL)) {
    throw new Error(`Refusing to crawl non-local staging URL: ${baseURL}`);
  }

  const roles = [
    {
      slug: 'owner',
      name: 'Group Owner',
      email: env.DEMO_OWNER_EMAIL,
      password: env.DEMO_OWNER_PASSWORD,
      isOwner: true,
      isAdmin: true,
    },
    {
      slug: 'company-admin',
      name: 'Company Administrator',
      email: env.DEMO_COMPANY_ADMIN_EMAIL,
      password: env.DEMO_COMPANY_ADMIN_PASSWORD,
      isOwner: false,
      isAdmin: true,
    },
    {
      slug: 'accountant',
      name: 'Accountant',
      email: env.DEMO_ACCOUNTANT_EMAIL,
      password: env.DEMO_ACCOUNTANT_PASSWORD,
      isOwner: false,
      isAdmin: false,
    },
    {
      slug: 'project-manager',
      name: 'Project Manager',
      email: env.DEMO_PROJECT_MANAGER_EMAIL,
      password: env.DEMO_PROJECT_MANAGER_PASSWORD,
      isOwner: false,
      isAdmin: false,
    },
    {
      slug: 'approver',
      name: 'Approver',
      email: env.DEMO_APPROVER_EMAIL,
      password: env.DEMO_APPROVER_PASSWORD,
      isOwner: false,
      isAdmin: false,
    },
    {
      slug: 'cashier',
      name: 'Cashier',
      email: env.DEMO_CASHIER_EMAIL,
      password: env.DEMO_CASHIER_PASSWORD,
      isOwner: false,
      isAdmin: false,
    },
    {
      slug: 'auditor',
      name: 'Read-only Auditor',
      email: env.DEMO_AUDITOR_EMAIL,
      password: env.DEMO_AUDITOR_PASSWORD,
      isOwner: false,
      isAdmin: false,
    },
  ];

  const browser = await chromium.launch({ headless: false });
  const report = {
    generatedAt: new Date().toISOString(),
    environment: env.DEMO_ENVIRONMENT,
    appUrl: baseURL,
    viewport: { width: 1920, height: 1080, deviceScaleFactor: 1 },
    roles: [],
  };

  try {
    for (const role of roles) {
      console.log(`Crawling role: ${role.slug}...`);
      const context = await browser.newContext({
        baseURL,
        viewport: { width: 1920, height: 1080 },
        deviceScaleFactor: 1,
        ignoreHTTPSErrors: true,
      });
      const page = await context.newPage();

      try {
        // 1. Login
        await page.goto('/');
        await page.getByLabel('Email').fill(role.email);
        await page.getByLabel('Password').fill(role.password);
        await page.getByRole('button', { name: 'Sign in' }).click();
        await page.getByRole('heading', { level: 1, name: /^Welcome/ }).waitFor({ timeout: 15000 });

        const homeInfo = await page.evaluate(() => {
          const h1 = document.querySelector('h1')?.textContent?.trim() ?? null;
          const navButtons = [
            ...document.querySelectorAll('nav[aria-label="Main menu"] button'),
          ].map((b) => b.textContent?.trim() ?? '');
          const companies = [
            ...document.querySelectorAll('ul[aria-label="Your companies"] [role="button"], ul[aria-label="Your companies"] div.MuiListItemButton-root'),
          ].map((el) => el.textContent?.replace(/\s+/g, ' ').trim() ?? '');
          return { h1, homeButtons: navButtons, listedCompanies: companies };
        });

        // 2. Open primary company (Malabar Infra Projects Private Limited)
        await page
          .getByRole('list', { name: 'Your companies' })
          .getByRole('button', { name: /Malabar Infra Projects Private Limited/ })
          .click();
        await page.getByRole('heading', { level: 1, name: 'Ledgers' }).waitFor({ timeout: 15000 });

        const ledgersUrl = new URL(page.url());
        const match = /^\/c\/([^/]+)/.exec(ledgersUrl.pathname);
        const primaryCompanyId = match?.[1] ?? '';

        // 3. Extract toolbar & sidebar navigation
        const layoutInfo = await page.evaluate(() => {
          const header = document.querySelector('header');
          const toolbarControls = header
            ? [...header.querySelectorAll('button, [role="button"], [aria-label]')]
                .map((el) => el.getAttribute('aria-label') || el.textContent?.trim() || '')
                .filter(Boolean)
            : [];
          const hasCompanySwitcher = Boolean(
            document.querySelector('[aria-label="Current company"]') ||
              [...document.querySelectorAll('header [role="combobox"], header button')].some((el) =>
                /MIP|Malabar Infra/i.test(el.textContent || ''),
              ),
          );
          const sideNav = document.querySelector('nav[aria-label="Side navigation"]');
          const lists = sideNav ? [...sideNav.querySelectorAll('ul[aria-label]')] : [];
          const navSections = lists.map((ul) => ({
            section: ul.getAttribute('aria-label'),
            items: [...ul.querySelectorAll('a[href]')].map((a) => ({
              label: a.textContent?.replace(/\d+$/, '').trim() ?? '',
              href: a.getAttribute('href') ?? '',
            })),
          }));
          return {
            toolbarControls: [...new Set(toolbarControls)],
            hasCompanySwitcher,
            navSections,
          };
        });

        // 4. Crawl every visible nav link
        const visitedScreens = [];
        const allNavItems = layoutInfo.navSections.flatMap((s) =>
          s.items.map((item) => ({ section: s.section, ...item })),
        );
        for (const item of allNavItems) {
          await page.goto(item.href);
          await page.waitForLoadState('networkidle').catch(() => {});
          await page.waitForTimeout(250);
          const state = await collectScreenState(page);
          const targetPath = item.href.split('?')[0];
          const actualPath = state.path.split('?')[0];
          visitedScreens.push({
            section: item.section,
            label: item.label,
            targetHref: item.href,
            finalPath: state.path,
            redirected: actualPath !== targetPath,
            h1: state.h1,
            roleChip: state.roleChip,
            alerts: state.alerts,
            buttons: state.buttons,
            gridSampleCount: state.gridSampleCount,
          });
        }

        // 5. Authorized Phase 1 Permission Probes
        const probes = [];
        const probeRoutes = [
          '/companies',
          '/backups',
          '/owner-dashboard',
          '/cash-position',
          '/group/account-mapping',
          '/group/consolidation',
          '/group/cash-flow',
          '/users',
          '/devices',
          `/c/${primaryCompanyId}/vouchers/new`,
          `/c/${primaryCompanyId}/bills/new`,
          `/c/${primaryCompanyId}/invoices/new`,
          `/c/${primaryCompanyId}/payments/new`,
          `/c/${primaryCompanyId}/receipts/new`,
          `/c/${primaryCompanyId}/reimbursements/new`,
          `/c/${primaryCompanyId}/employee-advances/new`,
          `/c/${primaryCompanyId}/parties/new`,
          `/c/${primaryCompanyId}/import`,
          `/c/${primaryCompanyId}/approvals`,
        ];

        for (const route of probeRoutes) {
          await page.goto(route);
          await page.waitForLoadState('networkidle').catch(() => {});
          await page.waitForTimeout(200);
          const state = await collectScreenState(page);
          probes.push({
            probedRoute: route,
            finalPath: state.path,
            redirected: state.path.split('?')[0] !== route,
            h1: state.h1,
            alerts: state.alerts,
            buttons: state.buttons.slice(0, 15),
          });
        }

        // Role-specific deep probes
        const specialChecks = {};
        if (role.slug === 'project-manager') {
          await page.goto(`/c/${primaryCompanyId}/projects`);
          await page.waitForLoadState('networkidle').catch(() => {});
          const projectsText = await page.locator('main, [role="grid"]').allInnerTexts();
          specialChecks.seesAssignedProject = projectsText.some((t) =>
            t.includes('NH-66 Kochi Bypass Flyover'),
          );
          specialChecks.seesUnassignedProject = projectsText.some((t) =>
            t.includes('Infopark Phase III Commercial Block'),
          );

          await page.goto(`/c/${primaryCompanyId}/parties`);
          await page.waitForLoadState('networkidle').catch(() => {});
          const firstRow = page.getByRole('grid', { name: 'Parties' }).getByRole('row').nth(1);
          if ((await firstRow.count()) > 0) {
            await firstRow.click();
            await page.waitForLoadState('networkidle').catch(() => {});
            const partyDetail = await collectScreenState(page);
            specialChecks.partyDetailH2s = partyDetail.h2s;
            specialChecks.partyHasDocumentsHeading = partyDetail.h2s.some((h) =>
              /document/i.test(h),
            );
          }
        }

        if (role.slug === 'cashier') {
          await page.goto(`/c/${primaryCompanyId}/petty-cash`);
          await page.waitForLoadState('networkidle').catch(() => {});
          const fundRow = page
            .getByRole('grid', { name: 'Petty cash funds' })
            .getByRole('row')
            .filter({ hasText: 'Kochi Site Petty Cash' });
          if ((await fundRow.count()) > 0) {
            await fundRow.first().click();
            await page.waitForLoadState('networkidle').catch(() => {});
            await page.waitForTimeout(200);
            specialChecks.pettyCashFundScreen = await collectScreenState(page);
          }
        }

        if (role.slug === 'approver') {
          await page.goto(`/c/${primaryCompanyId}/approvals`);
          await page.waitForLoadState('networkidle').catch(() => {});
          const inboxState = await collectScreenState(page);
          specialChecks.approvalsInbox = inboxState;
        }

        // 6. Sign out cleanly
        await page.goto('/home');
        await page.getByRole('button', { name: 'Sign out', exact: true }).click();
        await page.getByLabel('Email').waitFor({ timeout: 10000 });

        report.roles.push({
          slug: role.slug,
          name: role.name,
          primaryCompanyId,
          homeInfo,
          toolbarControls: layoutInfo.toolbarControls,
          hasCompanySwitcher: layoutInfo.hasCompanySwitcher,
          navSections: layoutInfo.navSections,
          visitedScreens,
          probes,
          specialChecks,
        });
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }

  writeFileSync(path.resolve('demo/crawl-report.json'), JSON.stringify(report, null, 2));
  console.log('Crawl completed cleanly. Report written to demo/crawl-report.json');
}

main().catch((err) => {
  console.error('Crawl failed:', err.message);
  process.exit(1);
});
