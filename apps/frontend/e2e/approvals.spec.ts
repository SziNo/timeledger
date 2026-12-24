import { expect, test } from '@playwright/test';
import { demoManager, signIn } from './demo';

// Needs the whole local stack. It decides nothing: a decision would use up the demo data's
// submitted weeks, and the test could not run twice. The decision's request is a unit test, its
// rules are the API's integration tests.
test('a manager opens a week waiting for them, and cannot reject it without a reason', async ({
  page,
}) => {
  await signIn(page, demoManager());
  await page.getByRole('link', { name: 'Approvals' }).click();

  const pending = page.getByTestId('pending');
  await expect(pending.first()).toBeVisible();
  await pending.first().click();

  await expect(page).toHaveURL(/\/approvals\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId('status')).toHaveText('submitted');
  await expect(page.getByTestId('sheet-total')).toHaveText(/^\d+:\d\d$/);

  await page.getByRole('button', { name: 'Reject' }).click();
  await expect(page.getByText('Write why the week is rejected.')).toBeVisible();
  await expect(page.getByTestId('status')).toHaveText('submitted');
});
