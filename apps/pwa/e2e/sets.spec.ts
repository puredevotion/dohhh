import { expect, test, type Page } from '@playwright/test';

async function signUp(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByLabel('Your name').fill('Author');
  await page.getByRole('button', { name: 'Start playing' }).click();
}

test('make a set, export it, delete it and import it again', async ({ page }) => {
  await signUp(page);
  await page.getByRole('button', { name: 'Question sets' }).click();
  await page.getByLabel('Set name').fill('Music');
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await page.getByRole('button', { name: 'Add a question' }).click();

  await page.getByLabel('Question', { exact: true }).fill('Who sang it?');
  await expect(page.getByText('not usable yet')).toBeVisible();
  for (const [index, answer] of ['Ann', 'Ben', 'Cas', 'Dee'].entries()) {
    await page.getByRole('textbox', { name: `Answer ${index + 1}` }).fill(answer);
  }
  await page.getByLabel('Answer 3 is correct').check();
  await page.getByLabel('Level').selectOption('phd');
  await expect(page.getByText('not usable yet')).toBeHidden();

  // Saved as typed: a reload loses nothing.
  await page.reload();
  await expect(page.getByLabel('Question', { exact: true })).toHaveValue('Who sang it?');
  await expect(page.getByLabel('Answer 3 is correct')).toBeChecked();
  await expect(page.getByLabel('Level')).toHaveValue('phd');

  await page.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByText('1 question', { exact: true })).toBeVisible();

  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export' }).click();
  const file = await (await downloading).path();

  await page.getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Delete for sure?' }).click();
  await expect(page.getByText('No sets yet')).toBeVisible();

  await page.locator('input[type=file]').setInputFiles(file);
  await expect(page.getByText('"Music" is saved')).toBeVisible();
  await expect(page.getByText('1 question', { exact: true })).toBeVisible();
});

test('a file that is not a set is refused', async ({ page }) => {
  await signUp(page);
  await page.goto('/#/sets');
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'x.txt', mimeType: 'text/plain', buffer: Buffer.from('{"v":1}') });
  await expect(page.getByText('not a Dohhh question set')).toBeVisible();
});
