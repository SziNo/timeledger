import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** A demo user of the local realm (made from the demo data; every password is "demo"). */
function demoUser(): { email: string; password: string } {
  const realm = JSON.parse(
    readFileSync(join(__dirname, '../../api/dev/keycloak/timeledger-realm.json'), 'utf8'),
  ) as { users: { email: string }[] };
  return { email: realm.users[0].email, password: 'demo' };
}

test('after signing in, the tokens are only in memory', async ({ page }) => {
  const user = demoUser();
  await page.goto('/');

  // The guard sends the browser to Keycloak.
  await page.waitForURL(/localhost:8180\/realms\/timeledger\//);
  await page.fill('#username', user.email);
  await page.fill('#password', user.password);
  await page.click('#kc-login');

  // Back in the app, signed in.
  await page.waitForURL(/localhost:4200\/week/);
  await expect(page.getByTestId('signed-in')).toBeVisible();

  const storage = await page.evaluate(() => ({
    local: Object.keys(localStorage),
    session: Object.keys(sessionStorage),
  }));
  expect(storage).toEqual({ local: [], session: [] });
});

test('a reload signs in again without a password, through the identity provider', async ({
  page,
}) => {
  const user = demoUser();
  await page.goto('/');
  await page.waitForURL(/localhost:8180/);
  await page.fill('#username', user.email);
  await page.fill('#password', user.password);
  await page.click('#kc-login');
  await expect(page.getByTestId('signed-in')).toBeVisible();

  // A reload empties the memory: the app goes to Keycloak, which still has a session and
  // sends the browser straight back. No login form on the way.
  // Keycloak answers with a redirect at once, so its page never shows: watch the requests.
  const visited: string[] = [];
  page.on('request', (request) => {
    if (request.isNavigationRequest()) {
      visited.push(request.url());
    }
  });
  await page.reload();
  await expect(page.getByTestId('signed-in')).toBeVisible();
  expect(visited.some((url) => url.includes('localhost:8180/realms/timeledger/protocol'))).toBe(
    true,
  );
  await expect(page.locator('#kc-login')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0);
});
