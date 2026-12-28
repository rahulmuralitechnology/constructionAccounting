import { describe, expect, it } from 'vitest';
import { resetEmail, resetLink } from './password-reset';

describe('resetLink', () => {
  it('points at the reset page on the public URL', () => {
    expect(resetLink('https://ledgerworks.office.example', 'abc_DEF-123')).toBe(
      'https://ledgerworks.office.example/reset-password?token=abc_DEF-123',
    );
  });
});

describe('resetEmail', () => {
  it('[SEC-002] [evidence:unit_test] escapes the display name in the HTML body', () => {
    const email = resetEmail({
      to: 'a@example.com',
      displayName: '<script>x</script>',
      link: 'https://example.com/reset-password?token=t',
      validFor: '60 minutes',
      forced: false,
    });
    expect(email.html).not.toContain('<script>');
    expect(email.text).toContain('https://example.com/reset-password?token=t');
    expect(email.subject).toBe('Reset your LedgerWorks password');
  });

  it('explains an administrator-forced reset', () => {
    const email = resetEmail({
      to: 'a@example.com',
      displayName: 'Asha',
      link: 'https://example.com/reset-password?token=t',
      validFor: '24 hours',
      forced: true,
    });
    expect(email.subject).toBe('Set a new LedgerWorks password');
    expect(email.text).toContain('administrator');
  });
});
