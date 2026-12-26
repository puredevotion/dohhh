import { expect, test, type Browser, type Page } from '@playwright/test';

// Two real phones over the real relays, so it is kept out of CI: a public relay
// having a bad day should not block a merge.
test.skip(!!process.env.CI, 'needs public relays');
test.setTimeout(180_000);

const slow = { timeout: 60_000 };

async function phone(browser: Browser, name: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/');
  await page.getByLabel('Your name').fill(name);
  await page.getByRole('button', { name: 'Start playing' }).click();
  return page;
}

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name });

async function joinWords(page: Page, words: string[]): Promise<void> {
  for (const [index, word] of words.entries()) {
    await page.getByLabel(new RegExp(`word ${index + 1}`, 'i')).fill(word);
  }
}

const codeOn = (page: Page): Promise<string[]> =>
  page
    .locator('.font-mono')
    .allTextContents()
    .then((all) => all.map((text) => text.trim()).filter((text) => /^[a-z]{3,6}$/.test(text)).slice(0, 4));

test('a pub quiz with a home-made set, from sharing to a new quiz master', async ({ browser }) => {
  const hana = await phone(browser, 'Hana');
  await button(hana, 'Question sets').click();
  await hana.getByLabel('Set name').fill('Music');
  await button(hana, /^Create$/).click();
  await button(hana, 'Add a question').click();
  await hana.getByLabel('Question', { exact: true }).fill('Who sang it?');
  for (const [i, answer] of ['Ann', 'Ben', 'Cas', 'Dee'].entries()) {
    await hana.getByRole('textbox', { name: `Answer ${i + 1}` }).fill(answer);
  }
  await hana.getByLabel('Level').selectOption('phd');
  await button(hana, 'Done').click();
  await button(hana, 'Done').click();

  // Share it phone to phone.
  await button(hana, 'Share').click();
  await expect(hana.getByText('Let the other phone scan this')).toBeVisible();
  const ada = await phone(browser, 'Ada');
  await ada.goto(`/#/sets?get=${(await codeOn(hana)).join('-')}`);
  await expect(ada.getByText('"Music" is saved')).toBeVisible(slow);
  await expect(hana.getByText('Received by 1 phone')).toBeVisible(slow);

  // Host a quiz. Bob has never seen the set.
  await hana.goto('/#/create');
  await button(hana, 'Pub quiz').click();
  await button(hana, 'Open the lobby').click();
  await expect(hana.getByText('You are hosting')).toBeVisible();
  const words = await codeOn(hana);
  const bob = await phone(browser, 'Bob');
  for (const [page, team] of [[ada, 'Reds'], [bob, 'Blues']] as const) {
    await page.goto('/#/join');
    await button(page, 'Type the words').click();
    await joinWords(page, words);
    await button(page, 'Join this game').click();
    await page.getByLabel('New team name').fill(team, slow);
    await button(page, /^Add$/).click();
    // Exactly this team's card, whichever order they arrived in.
    await page.locator('div.rounded-xl', { hasText: team }).getByRole('button', { name: 'Join' }).click();
    await expect(hana.locator('div.rounded-xl', { hasText: team })).toContainText(team === 'Reds' ? 'Ada' : 'Bob', slow);
  }
  await button(hana, 'Start the game').click();

  await hana.getByLabel('Question set').selectOption({ label: 'Music' });
  await button(hana, /Who sang it/).click();
  await button(hana, 'Ask this question').click();
  await expect(bob.getByText('Get ready')).toBeVisible(slow);
  await expect(bob.getByText('Who sang it?')).toBeHidden();
  await button(hana, 'Show the question').click();
  await expect(bob.getByText('Who sang it?')).toBeVisible(slow);

  await button(ada, /Ben/).click();
  await button(ada, /Ann/).click();
  await button(bob, /Dee/).click();
  await expect(hana.getByText('2 of 2 teams answered')).toBeVisible(slow);
  await button(hana, 'Close answers').click();
  await button(hana, 'Reveal the answer').click();
  await expect(bob.getByText('+5', { exact: true })).toBeVisible(slow);
  await expect(bob.getByText('-3', { exact: true }).first()).toBeVisible();

  // Bob takes the role; his team empties; Hana gets a team only when she picks one.
  await button(hana, 'Change quiz master').click();
  await button(hana, /Bob/).click();
  await expect(hana.getByText('Blues will have no players left')).toBeVisible();
  await button(hana, 'Hand over').click();
  await expect(bob.getByText('You are the quiz master')).toBeVisible(slow);
  await expect(hana.getByText('Pick a team')).toBeVisible();

  // A reload keeps the role, and the questions come back from the others.
  await bob.reload();
  await expect(bob.getByText('You are the quiz master')).toBeVisible(slow);
  await expect(bob.getByText('Who sang it?').first()).toBeVisible(slow);

  await button(bob, 'Finish quiz').click();
  await button(bob, 'Finish and show the winner').click();
  await expect(hana.getByText('Reds win')).toBeVisible(slow);
  await button(bob, 'Save the set "Music"').click();
  await expect(bob.getByText('"Music" is saved')).toBeVisible();
});
