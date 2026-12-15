import type { APIRequestContext } from '@playwright/test';
import { expect } from '@playwright/test';
import {
  EMPTY_COMPANY,
  gstinCheckCharacter,
  type Company,
  type CompanyRole,
} from '@ledgerworks/domain';
import { compose, DEPLOY_URL, isNativeE2e, runServerCli } from './deployment';

export interface TestCompany {
  code: string;
  legalName: string;
  pan: string;
  gstin: string;
}

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const randomLetters = (count: number) =>
  Array.from({ length: count }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join('');
export const randomDigits = (count: number) =>
  Array.from({ length: count }, () => Math.floor(Math.random() * 10)).join('');

/** A unique code and a valid Maharashtra GSTIN built around a random PAN. */
export function newCompany(label: string): TestCompany {
  const pan = `${randomLetters(3)}C${randomLetters(1)}${randomDigits(4)}${randomLetters(1)}`;
  const first14 = `27${pan}1Z`;
  return {
    code: `E${randomLetters(3)}${randomDigits(3)}`,
    legalName: `E2E ${label} Constructions ${randomDigits(4)} Private Limited`,
    pan,
    gstin: first14 + gstinCheckCharacter(first14),
  };
}

/** Creates a company through the API using an owner's signed-in request context. */
export async function createCompanyViaApi(
  request: APIRequestContext,
  label: string,
): Promise<Company> {
  const company = newCompany(label);
  const response = await request.post(`${DEPLOY_URL}/api/companies`, {
    data: {
      ...EMPTY_COMPANY,
      ...company,
      addressLine1: '12 MG Road',
      city: 'Pune',
      stateCode: '27',
      pincode: '411001',
    },
  });
  expect(response.status(), await response.text()).toBe(201);
  return (await response.json()) as Company;
}

/** Grants a user Accountant access to a company. */
export function grantCompany(email: string, companyCode: string, role: CompanyRole = 'accountant') {
  const cliArgs = [
    'grant-company',
    '--email',
    email,
    '--company',
    companyCode,
    '--role',
    role,
  ];
  if (isNativeE2e()) {
    runServerCli(cliArgs);
  } else {
    compose(['exec', '-T', 'api', 'node', 'dist/cli.js', ...cliArgs]);
  }
}
