import { Page, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** The demo users of the local realm (made from the demo data); every password is "demo". */
function realmEmails(): string[] {
  const realm = JSON.parse(
    readFileSync(join(__dirname, '../../api/dev/keycloak/timeledger-realm.json'), 'utf8'),
  ) as { users: { email: string }[] };
  return realm.users.map((user) => user.email);
}

/** The first user of the realm: enough where the role does not matter. */
export function anyDemoUser(): string {
  return realmEmails()[0];
}

/** A member (not a manager or admin) of Lindqvale Ltd, on three open projects. */
export function demoMember(): string {
  const email = 'zoltan.bramwick@lindqvale.example.com';
  if (!realmEmails().includes(email)) {
    throw new Error(`${email} is not in the realm: the demo data changed`);
  }
  return email;
}

/** The manager of Lindqvale Ltd: several weeks wait for their decision in the demo data. */
export function demoManager(): string {
  const email = 'rita.bramwick@lindqvale.example.com';
  if (!realmEmails().includes(email)) {
    throw new Error(`${email} is not in the realm: the demo data changed`);
  }
  return email;
}

/** An admin of Lindqvale Ltd. */
export function demoAdmin(): string {
  const email = 'cili.thornaby@lindqvale.example.com';
  if (!realmEmails().includes(email)) {
    throw new Error(`${email} is not in the realm: the demo data changed`);
  }
  return email;
}

/** Opens the app, signs in at Keycloak, and waits until the app shows the user. */
export async function signIn(page: Page, email: string, path = '/'): Promise<void> {
  await page.goto(path);
  await page.waitForURL(/localhost:8180\/realms\/timeledger\//);
  await page.fill('#username', email);
  await page.fill('#password', 'demo');
  await page.click('#kc-login');
  await expect(page.getByTestId('signed-in')).toBeVisible();
}
