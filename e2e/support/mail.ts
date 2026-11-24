import { expect } from '@playwright/test';
import { MAILPIT_URL } from './deployment';

interface MessageSummary {
  ID: string;
  Subject: string;
}

export interface Email {
  Subject: string;
  Text: string;
}

async function search(address: string): Promise<MessageSummary[]> {
  const query = encodeURIComponent(`to:"${address}"`);
  const response = await fetch(`${MAILPIT_URL}/api/v1/search?query=${query}`);
  if (!response.ok) throw new Error(`Mailpit search failed: ${response.status}`);
  return ((await response.json()) as { messages: MessageSummary[] }).messages;
}

export async function countEmails(address: string): Promise<number> {
  return (await search(address)).length;
}

/** Waits until `address` has received more than `alreadyReceived` emails and returns the newest. */
export async function waitForEmail(address: string, alreadyReceived = 0): Promise<Email> {
  let newest: MessageSummary | undefined;
  await expect
    .poll(
      async () => {
        const messages = await search(address);
        newest = messages[0];
        return messages.length;
      },
      { timeout: 15_000, message: `waiting for an email to ${address}` },
    )
    .toBeGreaterThan(alreadyReceived);

  const response = await fetch(`${MAILPIT_URL}/api/v1/message/${newest!.ID}`);
  return (await response.json()) as Email;
}

function extractLink(email: Email, path: string): string {
  const match = email.Text.match(new RegExp(`https://\\S+/${path}\\?token=[\\w-]+`));
  if (!match) throw new Error(`No ${path} link in email:\n${email.Text}`);
  return match[0];
}

export const extractResetLink = (email: Email) => extractLink(email, 'reset-password');

export const extractInviteLink = (email: Email) => extractLink(email, 'accept-invite');
