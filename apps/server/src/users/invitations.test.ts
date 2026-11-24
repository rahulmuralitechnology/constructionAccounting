import { describe, expect, it } from 'vitest';
import { invitationEmail, invitationLink } from './invitations';

describe('invitationLink', () => {
  it('points at the accept page with the token', () => {
    expect(invitationLink('https://books.example.in', 'abc_123')).toBe(
      'https://books.example.in/accept-invite?token=abc_123',
    );
  });
});

describe('invitationEmail', () => {
  it('names the company and role and escapes HTML', () => {
    const message = invitationEmail({
      to: 'meera@example.in',
      displayName: 'Meera <script>',
      invitedBy: 'Asha',
      companyName: 'Sharma & Sons',
      roleLabel: 'Accountant',
      link: 'https://books.example.in/accept-invite?token=t',
    });
    expect(message.text).toContain('as Accountant for Sharma & Sons');
    expect(message.html).toContain('Meera &#60;script&#62;');
    expect(message.html).toContain('Sharma &#38; Sons');
  });
});
