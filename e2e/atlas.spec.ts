import { expect, type Page, test } from '@playwright/test';

/** What the tests need from `window.atlas`. */
interface AtlasHandle {
  ready: { get(): boolean };
  flat: { get(): boolean };
  selection: { get(): string | null };
  clock: { now: number; playing: { get(): boolean } };
  map: {
    getZoom(): number;
    getCenter(): { lng: number; lat: number };
    queryRenderedFeatures(
      box: [[number, number], [number, number]],
      options: { layers: string[] },
    ): { properties: { name: string }; state: { covered?: boolean } }[];
  };
}
declare global {
  interface Window {
    atlas?: AtlasHandle;
  }
}

const day = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d) / 86_400_000;
const problems: string[] = [];

async function open(page: Page, hash = '') {
  problems.length = 0;
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  page.on('request', (r) => {
    const { hostname, protocol } = new URL(r.url());
    if (protocol.startsWith('http') && hostname !== 'localhost')
      problems.push(`left for ${r.url()}`);
  });
  // Other services are not under test, and their moods should not decide the result.
  const pixel = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
  );
  await page.route(/\/v1\/(relief|media)\/|\/picture/, (route) =>
    route.fulfill({ contentType: 'image/png', body: pixel }),
  );
  await page.route(/\/article/, (route) =>
    route.fulfill({
      json: {
        title: 'Article',
        extract: 'Text',
        url: 'https://example.org',
        license: 'CC BY-SA 4.0',
        picture: null,
      },
    }),
  );
  await page.goto(`/atlas${hash}`);
  await page.waitForFunction(() => window.atlas?.ready.get(), null, { timeout: 40_000 });
}
const now = (page: Page) => page.evaluate(() => window.atlas?.clock.now ?? Number.NaN);

test.afterEach(() => expect(problems).toEqual([]));

test('opens on a moment in history without talking to anyone else', async ({ page }) => {
  await open(page);
  await expect(page.locator('h1')).toBeVisible();
  await expect(page.locator('canvas').first()).toBeVisible();
});

test('a link restores time, place and record', async ({ page }) => {
  await open(page, '#t=1939-09-12&s=30&at=52.00,20.00,5.50&r=ww2:battle-of-the-bzura');
  await expect(page.getByRole('heading', { name: 'Schlacht an der Bzura' })).toBeVisible();
  expect(Math.abs((await now(page)) - day(1939, 9, 12))).toBeLessThan(1.5);
  const view = await page.evaluate(() => window.atlas?.map.getZoom());
  expect(view).toBeCloseTo(5.5, 0);
});

test('a record leads to its page and to the form for corrections', async ({ page }) => {
  await open(page, '#r=ww2:battle-of-wizna');
  await expect(page.getByRole('link', { name: 'Als Seite lesen' })).toHaveAttribute(
    'href',
    '/de/events/ww2/battle-of-wizna',
  );
  await expect(page.getByRole('link', { name: 'Fehler melden' })).toHaveAttribute(
    'href',
    /github\.com\/.*template=correction\.yml&record=ww2%3Abattle-of-wizna/,
  );
});

test('a link stays in the address while the atlas is loading', async ({ page }) => {
  // On a slow line the relief takes a while, and someone may reload in the meantime.
  await page.route(/\/v1\/relief\//, () => {});
  await page.goto('/atlas#t=1939-09-12&s=30&at=52.00,20.00,5.50');
  await page.waitForFunction(() => window.atlas !== undefined, null, { timeout: 40_000 });
  await page.waitForTimeout(3000);
  expect(await page.evaluate(() => window.atlas?.ready.get())).toBe(false);
  expect(page.url()).toContain('t=1939-09-12');
});

test('names on the map give way to the list of events', async ({ page }) => {
  await open(page, '#t=1648-05-01&s=9000&at=48,30,3.1');
  const list = page.getByRole('region', { name: 'Zu dieser Zeit' }).getByRole('list');
  // It takes a few frames, and without a graphics card each can last more than a second.
  await expect(list.getByRole('listitem')).not.toHaveCount(0, { timeout: 40_000 });
  const names = () =>
    list.evaluate((element) => {
      const { left, top, right, bottom } = element.getBoundingClientRect();
      const box: [[number, number], [number, number]] = [
        [left, top],
        [right, bottom],
      ];
      const found = window.atlas?.map.queryRenderedFeatures(box, {
        layers: ['label-state', 'mark'],
      });
      return (found ?? []).map((f) => `${f.properties.name}: ${f.state.covered === true}`);
    });
  await expect.poll(names).toContain('Königreich Frankreich: true');
  await expect.poll(async () => (await names()).filter((n) => n.endsWith('false'))).toEqual([]);
});

test('a link plays a story in the language it was read in', async ({ page }) => {
  await open(page, '#lang=en&story=rome:rise-and-fall');
  await expect(page.getByRole('heading', { name: 'A few huts by the Tiber' })).toBeVisible();
});

test('search finds a record, opens it and moves time there', async ({ page }) => {
  await open(page, '#t=1500&s=4000&at=30.00,20.00,2.00');
  await page.keyboard.press('/');
  await page.getByRole('dialog').getByRole('combobox').fill('westerpl');
  await page
    .getByRole('dialog')
    .getByRole('option', { name: /Westerplatte/ })
    .first()
    .click();
  await expect(page.getByRole('heading', { name: /Westerplatte/ })).toBeVisible();
  await expect.poll(() => now(page)).toBeGreaterThan(day(1939, 8, 31));
  await expect(page.getByRole('link', { name: /Wikipedia/ }).first()).toBeVisible();
});

test('search understands dates', async ({ page }) => {
  await open(page, '#t=1500&s=4000&at=30.00,20.00,2.00');
  await page.keyboard.press('/');
  await page.getByRole('dialog').getByRole('combobox').fill('44 v. Chr.');
  await page.keyboard.press('Enter');
  await expect(page.locator('.date-main')).toContainText('44 v. Chr.');
});

test('time plays and stops', async ({ page }) => {
  await open(page, '#t=1939-09-05&s=40&at=52.00,20.00,5.00');
  const before = await now(page);
  await page.keyboard.press('Space');
  await expect.poll(() => now(page), { timeout: 15_000 }).toBeGreaterThan(before + 0.2);
  await page.keyboard.press('Space');
  const stopped = await now(page);
  await page.waitForTimeout(400);
  expect(await now(page)).toBe(stopped);
});

test('the story runs and can be left', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: /Wie der Zweite Weltkrieg begann/ }).click();
  await expect(page.getByRole('heading', { name: /Ein Vertrag/ })).toBeVisible();
  await page.locator('.progress button').nth(7).click();
  await expect(page.getByRole('heading', { name: '1. September 1939' })).toBeVisible();
  await page.getByRole('button', { name: 'Geschichte verlassen' }).click();
  await expect(page.locator('.story')).toHaveCount(0);
});

test('one story leads to the next', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: /Wie der Zweite Weltkrieg begann/ }).click();
  await page.locator('.progress button').last().click();
  await expect(page.getByRole('heading', { name: 'Ein Land wird ausgelöscht' })).toBeVisible();
  // Play at the very end shows the last page once more.
  await page.getByRole('button', { name: 'Anhalten' }).click();
  await page.evaluate((later) => window.atlas?.clock.seek(later), day(1945, 1, 1));
  await page.getByRole('button', { name: 'Abspielen' }).click();
  await expect.poll(() => now(page)).toBeLessThan(day(1940, 1, 1));
  await page.getByRole('button', { name: 'Wie es weiterging' }).click();
  await expect(page.getByRole('heading', { name: 'Acht Monate Warten' })).toBeVisible();
  await page.locator('.progress button').nth(8).click();
  await expect(page.getByRole('heading', { name: 'Dünkirchen' })).toBeVisible();
  await expect.poll(() => now(page)).toBeGreaterThan(day(1940, 5, 26));
});

test('a story without a sequel ends with the open globe', async ({ page }) => {
  await open(page);
  const rome = page.getByRole('button', { name: /Rom, vom Dorf zum Weltreich/ });
  await expect(rome).toContainText('753\u00a0v. Chr. – 476');
  await rome.click();
  await page.locator('.progress button').last().click();
  await expect(page.getByRole('heading', { name: 'Der Letzte heißt Romulus' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Wie es weiterging' })).toHaveCount(0);
  await page.locator('.story').getByRole('button', { name: 'Selbst erkunden' }).click();
  await expect(page.locator('.story')).toHaveCount(0);
});

test('a story reads itself aloud and turns its pages', async ({ page }) => {
  // Listens in on what is played, and plays it ten times as fast.
  await page.addInitScript(() => {
    const played: number[] = [];
    Object.assign(window, { played });
    const { start } = AudioBufferSourceNode.prototype;
    AudioBufferSourceNode.prototype.start = function (...when) {
      played.push(this.buffer?.duration ?? 0);
      this.playbackRate.value = 10;
      start.apply(this, when);
    };
  });
  const played = () => page.evaluate(() => (window as unknown as { played: number[] }).played);
  await open(page);
  await page.getByRole('button', { name: /Wie der Zweite Weltkrieg begann/ }).click();
  await expect(page.getByRole('heading', { name: /Ein Vertrag/ })).toBeVisible();
  expect(await played()).toEqual([]);
  await page.getByRole('button', { name: 'Vorlesen' }).click();
  await expect(page.locator('.page [data-state="now"]')).toHaveCount(1);
  await expect.poll(async () => (await played()).length).toBeGreaterThan(1);
  await expect(page.locator('.page')).toContainText('Am 7. März 1936 marschieren');

  await page.getByRole('button', { name: 'Anhalten' }).click();
  const sentences = (await played()).length;
  // Not to wait for the rest of the journey through time.
  await page.evaluate((end) => window.atlas?.clock.seek(end), day(1936, 3, 14));
  expect(await played()).toHaveLength(sentences);
  await page.getByRole('button', { name: 'Abspielen' }).click();
  await expect(page.getByRole('heading', { name: 'Österreich verschwindet' })).toBeVisible();
  // One heading and four sentences, and the one that was interrupted a second time.
  const all = await played();
  expect(all.length).toBeGreaterThanOrEqual(5);
  expect(Math.min(...all)).toBeGreaterThan(0.5);
  await page.getByRole('button', { name: 'Vorlesen' }).click();
  await expect(page.locator('.page [data-state]')).toHaveCount(0);
});

test('a voice of the device steps in where nothing has been recorded', async ({ page }) => {
  // The browser of the tests has no voices. This one says a sentence in a tenth of a second.
  await page.addInitScript(() => {
    const said: string[] = [];
    class Utterance {
      onstart?: () => void;
      onend?: () => void;
      constructor(readonly text: string) {}
    }
    const voices = [
      { name: 'Far away', lang: 'de-DE', localService: false },
      { name: 'Test', lang: 'de-DE', localService: true },
    ];
    const speechSynthesis = {
      getVoices: () => voices,
      addEventListener: () => {},
      cancel: () => {},
      speak: (utterance: Utterance & { voice: { name: string } }) => {
        said.push(`${utterance.voice.name}: ${utterance.text}`);
        setTimeout(() => utterance.onstart?.(), 10);
        setTimeout(() => utterance.onend?.(), 100);
      },
    };
    for (const [name, value] of Object.entries({
      said,
      speechSynthesis,
      SpeechSynthesisUtterance: Utterance,
    }))
      Object.defineProperty(window, name, { value });
  });
  await open(page);
  await page.route(/\/v1\/records\/[^/?]+$/, async (route) => {
    const response = await route.fetch();
    const { voice: _, ...detail } = await response.json();
    await route.fulfill({ response, json: detail });
  });
  // The choice can be made before the story begins.
  await page.getByRole('switch', { name: 'Vorlesen' }).click();
  await page.getByRole('button', { name: /Wie der Zweite Weltkrieg begann/ }).click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { said: string[] }).said))
    .toContain(
      'Test: Am siebten März neunzehnhundertsechsunddreißig marschieren deutsche Truppen ins Rheinland ein.',
    );
  // The story goes on loading. A request that outlives the test would count as a failure.
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('language and projection can be changed', async ({ page }) => {
  await open(page, '#t=1939-09-05&s=40&at=52.00,20.00,3.00');
  await page.getByRole('button', { name: 'English' }).click();
  await expect(page.locator('.date-main')).toContainText('5 September 1939');
  await page.getByRole('button', { name: /map/i }).click();
  await expect.poll(() => page.evaluate(() => window.atlas?.flat.get())).toBe(true);
});

test('the operator and the privacy notice are one click away', async ({ page }) => {
  await open(page);
  await page.getByRole('link', { name: 'Impressum und Datenschutz' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Impressum und Datenschutz');
  await expect(page.getByText('First name and surname').first()).toBeVisible();
  await page.getByRole('link', { name: 'English' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Legal notice and privacy');
  expect(problems).toEqual([]);
});

for (const [width, height] of [
  [920, 740],
  [1100, 680],
  [1280, 722],
  [1366, 801],
  [375, 740],
  [375, 664],
  [375, 553],
] as const)
  test(`the start page fits on a screen of ${width} by ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    const title = await page.locator('.intro h1').boundingBox();
    const link = await page.locator('.intro .legal').boundingBox();
    const date = await page.locator('.date').boundingBox();
    if (!title || !link || !date) throw new Error('Something is missing on the start page');
    expect(title.y).toBeGreaterThan(0);
    expect(date.y - link.y - link.height).toBeGreaterThan(5);
  });

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test('details open as a sheet that can be closed', async ({ page }) => {
    await open(page, '#t=1939-09-01&s=30&at=54.40,18.70,5.00&r=ww2:battle-of-westerplatte');
    await expect(page.getByRole('heading', { name: /Westerplatte/ })).toBeVisible();
    await page.getByRole('button', { name: 'Schließen' }).click();
    await expect(page.locator('.detail')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );
  });
});
