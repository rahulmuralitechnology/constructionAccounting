import type { Page } from '@playwright/test';
import { expect } from '../fixtures';
import type { TestUser } from '../../support/deployment';
import { signInUi, signOutUi } from '../../support/ui';
import { totpCode } from '../helpers';

export class AuthPage {
  constructor(private readonly page: Page) {}

  async gotoLogin(): Promise<void> {
    await this.page.goto('/');
    await expect(
      this.page.getByRole('heading', { level: 1, name: 'Sign in to SAAMS Accountings' }),
    ).toBeVisible();
  }

  async submitCredentials(email: string, password: string): Promise<void> {
    await this.page.getByLabel('Email').fill(email);
    await this.page.getByLabel('Password').fill(password);
    await this.page.getByRole('button', { name: 'Sign in' }).click();
  }

  async signIn(user: TestUser): Promise<void> {
    await signInUi(this.page, user);
  }

  async signOut(): Promise<void> {
    await signOutUi(this.page);
  }

  async expectLoginError(message: string | RegExp): Promise<void> {
    await expect(this.page.getByRole('alert')).toHaveText(message);
  }

  async setupMfa(): Promise<{ secret: string; recoveryCodes: string[] }> {
    await this.page.goto('/security');
    await expect(this.page.getByRole('heading', { level: 1, name: 'Security' })).toBeVisible();
    await this.page.getByRole('button', { name: 'Set up two-step verification' }).click();
    await expect(
      this.page.getByRole('img', { name: 'QR code for your authenticator app' }),
    ).toBeVisible();
    const secret = (await this.page.getByLabel('Setup key').textContent())!.trim();

    await this.page.getByLabel(/^6-digit code/).fill(totpCode(secret));
    await this.page.getByRole('button', { name: 'Turn on' }).click();
    const codesList = this.page.getByRole('list', { name: 'Recovery codes' }).getByRole('listitem');
    await expect(codesList).toHaveCount(10);
    const recoveryCodes = (await codesList.allTextContents()).map((c) => c.trim());
    await this.page.getByRole('button', { name: 'I have saved my recovery codes' }).click();
    await expect(this.page.getByText('On', { exact: true })).toBeVisible();
    return { secret, recoveryCodes };
  }

  async submitMfaCode(code: string): Promise<void> {
    await expect(
      this.page.getByRole('heading', { level: 1, name: 'Two-step verification' }),
    ).toBeVisible();
    await this.page.getByLabel(/^(Authentication code|Recovery code)/).fill(code);
    await this.page.getByRole('button', { name: 'Verify' }).click();
  }

  async submitRecoveryCode(code: string): Promise<void> {
    await this.page.getByRole('button', { name: /Use a recovery code/i }).click();
    await this.page.getByLabel(/^(Authentication code|Recovery code)/).fill(code);
    await this.page.getByRole('button', { name: 'Verify' }).click();
  }

  async requestPasswordReset(email: string): Promise<void> {
    await this.page.getByRole('button', { name: 'Forgot password?' }).click();
    await expect(
      this.page.getByRole('heading', { level: 1, name: 'Reset your password' }),
    ).toBeVisible();
    await this.page.getByLabel('Email').fill(email);
    await this.page.getByRole('button', { name: 'Send reset link' }).click();
    await expect(this.page.getByRole('alert')).toContainText(
      `If an account exists for ${email}`,
    );
  }

  async completePasswordReset(resetLink: string, newPassword: string): Promise<void> {
    await this.page.goto(resetLink);
    await expect(
      this.page.getByRole('heading', { level: 1, name: 'Choose a new password' }),
    ).toBeVisible();
    await this.page.getByLabel(/^New password/).fill(newPassword);
    await this.page.getByLabel('Confirm new password').fill(newPassword);
    await this.page.getByRole('button', { name: 'Set new password' }).click();
  }

  async acceptInvite(inviteLink: string, password: string): Promise<void> {
    await this.page.goto(inviteLink);
    await expect(
      this.page.getByRole('heading', { level: 1, name: 'Accept your invitation' }),
    ).toBeVisible();
    await this.page.getByLabel(/^Password/).fill(password);
    await this.page.getByLabel(/^Confirm password/).fill(password);
    await this.page.getByRole('button', { name: 'Accept invitation' }).click();
    await expect(
      this.page.getByRole('alert').filter({ hasText: 'Your account is ready' }),
    ).toBeVisible();
  }
}
