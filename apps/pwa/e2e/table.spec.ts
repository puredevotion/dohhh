import { expect, test, type Page } from '@playwright/test';

import { button, inviteLink, newPhone, Relay } from './phones.js';

test.setTimeout(120_000);
const soon = { timeout: 20_000 };

const role = (page: Page) => page.getByTestId('role');
const options = (page: Page) => page.locator('main button.rounded-2xl');

async function host(page: Page, name: string, team: string): Promise<void> {
  await page.getByLabel('Your name').fill(name);
  await button(page, 'Start playing').click();
  await button(page, 'Host a game').click();
  await button(page, 'Open the lobby').click();
  await makeTeam(page, team);
}

async function makeTeam(page: Page, team: string): Promise<void> {
  await page.getByLabel('New team name').fill(team);
  await button(page, 'Create').click();
}

/** Scan the code with a phone that has never seen the app, and pick a name. */
async function accept(page: Page, name: string): Promise<void> {
  await expect(page.getByText("You're invited to a game")).toBeVisible();
  await page.getByLabel('Your name').fill(name);
  await button(page, 'Join the game').click();
  await expect(page.getByText(`You're in, ${name}.`)).toBeVisible(soon);
}

test('from scanning the code to one player at a time picking the category', async ({ browser }) => {
  const relay = new Relay();
  const ada = await newPhone(browser, relay);
  await host(ada, 'Ada', 'Reds');
  const link = await inviteLink(ada);

  // Never opened the app: one screen, one name, and straight into the game.
  const bob = await newPhone(browser, relay, link);
  await accept(bob, 'Bob');
  await makeTeam(bob, 'Blues');
  await expect(bob.getByText("You're on Blues. Ada starts the game.")).toBeVisible();
  // The phone's back button does not lead back to the scanner.
  expect(new URL(bob.url()).hash).toBe('#/lobby');

  const cas = await newPhone(browser, relay, link);
  await accept(cas, 'Cas');
  await cas.locator('div.rounded-xl', { hasText: 'Blues' }).getByRole('button', { name: 'Join' }).click();
  await expect(ada.locator('div.rounded-xl', { hasText: 'Blues' })).toContainText('Cas', soon);
  await button(ada, 'Start the game').click();

  // Dealt by itself, and only Bob gets to choose.
  await expect(role(bob)).toHaveText('You choose: which category does Reds get?', soon);
  await expect(role(ada)).toHaveText('Your turn. Bob is picking a category for you.', soon);
  await expect(role(cas)).toHaveText('Bob is picking the category for Reds.', soon);
  await expect(options(bob)).toHaveCount(3);
  await expect(options(cas)).toHaveCount(0);
  await expect(ada.getByText(/Time's up/)).toBeHidden();
  await options(bob).first().click();

  await expect(role(ada)).toHaveText('Your turn. Choose how hard.', soon);
  await button(ada, /Too easy/).click();
  await expect(role(cas)).toHaveText("Reds is answering. You're watching.", soon);

  // The clock stays in view however far down the answers are.
  await ada.setViewportSize({ width: 390, height: 420 });
  await ada.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(ada.getByRole('timer')).toBeInViewport();
  await expect(role(ada)).toBeInViewport();

  // Another language is this phone's business only, and the answers stay in place.
  const answers = (page: Page) => page.locator('main button', { hasText: /^[A-D]/ });
  const english = await cas.locator('main').innerText();
  await button(cas, 'Nederlands').click();
  await expect(role(cas)).toHaveText('Reds geeft antwoord. Jij kijkt mee.');
  await expect(cas.locator('main')).not.toHaveText(english);
  await expect(answers(cas)).toHaveCount(4);
  await expect(role(ada)).toHaveText('Your turn. Answer now.');
  await button(cas, 'English').click();
  await expect.poll(() => answers(cas).allInnerTexts()).toEqual(await answers(ada).allInnerTexts());

  // Whoever answers, the next pick is not Bob's when somebody else can do it.
  await answers(ada).first().click();
  await expect(role(bob)).not.toHaveText(/^You choose/, soon);

  // Too late for the start, not too late to play.
  const dee = await newPhone(browser, relay, link);
  await dee.getByLabel('Your name').fill('Dee');
  await button(dee, 'Join the game').click();
  await button(dee, 'Play with Reds').click(soon);
  await expect(dee.getByText('Join in? Choose a team')).toBeHidden();
  await button(ada, 'Players, invite, leave').click();
  await expect(ada.locator('main')).toContainText('Dee', soon);

  // Leaving asks first, and the way back is the first thing on the home screen.
  await button(dee, 'Players, invite, leave').click();
  await button(dee, 'Leave the game').click();
  await button(dee, /^Leave$/).last().click();
  await button(dee, 'Back to your game').click();
  await expect(role(dee)).toBeVisible(soon);
});

test('a picker who does nothing costs the other team no points', async ({ browser }) => {
  const relay = new Relay();
  const ada = await newPhone(browser, relay);
  await host(ada, 'Ada', 'Reds');
  const bob = await newPhone(browser, relay, await inviteLink(ada));
  await accept(bob, 'Bob');
  await makeTeam(bob, 'Blues');
  await expect(ada.locator('div.rounded-xl', { hasText: 'Blues' })).toContainText('Bob', soon);
  await button(ada, 'Start the game').click();
  // The clock starts with the cards on the table.
  await expect(options(bob)).toHaveCount(3, soon);

  // Only what the phone reads off its clock: running its timers forward as well
  // would time out the connection.
  await bob.evaluate(() => {
    const now = Date.now.bind(Date);
    Date.now = () => now() + 46_000;
  });
  await expect(role(ada)).toHaveText('Your turn. Choose how hard.', soon);
  await expect(ada.getByText('ran out of time')).toBeHidden();
});

test('says so when a link is broken or leads to no game', async ({ browser }) => {
  const relay = new Relay();
  const page = await newPhone(browser, relay, '/#/join?t=dh1.nonsense');
  await page.getByLabel('Your name').fill('Ada');
  await button(page, 'Start playing').click();
  await expect(page.getByText(/This invitation doesn't work/)).toBeVisible();

  const eve = await newPhone(browser, relay);
  await host(eve, 'Eve', 'Reds');
  const link = await inviteLink(eve);
  await eve.context().close();
  await page.goto(link);
  await expect(page.getByText('Joining...')).toBeVisible(soon);
  await expect(page.getByText(/We can't find the game/)).toBeVisible(soon);
  await button(page, 'Back to home').click();
  await expect(button(page, 'Host a game')).toBeVisible();
});
