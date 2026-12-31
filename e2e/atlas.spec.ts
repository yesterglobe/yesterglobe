import { expect, type Page, test } from '@playwright/test';

type Box = [[number, number], [number, number]];

/** What the tests need from `window.atlas`. */
interface AtlasHandle {
  ready: { get(): boolean };
  flat: { get(): boolean };
  selection: { get(): string | null };
  clock: { now: number; seek(day: number): void };
  window: { get(): { start: number; end: number } };
  map: {
    getZoom(): number;
    getCenter(): { lng: number; lat: number };
    queryRenderedFeatures(...where: [Box, { layers: string[] }] | [{ layers: string[] }]): {
      properties: { name: string };
      state: { covered?: boolean };
    }[];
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

test('an event that is not over says since when it lasts', async ({ page }) => {
  await open(page, '#t=2023-01-01&s=30&at=48.00,31.00,4.00&r=europe:russian-invasion-of-ukraine');
  await expect(page.locator('.when')).toHaveText(/^seit 24\. Februar 2022/);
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

test('a note scrolls below the menu and the button that closes it', async ({ page }) => {
  await open(page, '#r=milestone:columbus-landfall');
  const content = page.locator('.detail .content');
  await expect(content.getByRole('heading', { name: /Kolumbus/ })).toBeVisible();
  await content.evaluate((e) => e.scrollTo(0, 200));
  expect(await content.evaluate((e) => e.scrollTop)).toBeGreaterThan(100);
  const top = (await content.boundingBox())?.y ?? 0;
  for (const above of [page.locator('.tools'), page.getByRole('button', { name: 'Schließen' })]) {
    const box = await above.boundingBox();
    expect((box?.y ?? 999) + (box?.height ?? 0)).toBeLessThanOrEqual(top);
  }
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
  await expect.poll(names).toContain('Königreich England: true');
  await expect.poll(async () => (await names()).filter((n) => n.endsWith('false'))).toEqual([]);
});

test('the list of events ends above the date on a low screen', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 640 });
  await open(page, '#t=1864-12-12&s=120&at=33.00,-82.70,5.80');
  const list = page.getByRole('region', { name: 'Zu dieser Zeit' }).getByRole('list');
  await expect(list.getByRole('listitem')).not.toHaveCount(0, { timeout: 40_000 });
  const legend = page.getByText('Land indigener Völker');
  await expect(legend).toBeVisible();
  const [above, below] = [await list.boundingBox(), await legend.boundingBox()];
  if (!above || !below) throw new Error('The list or the line is missing');
  expect(above.y + above.height).toBeLessThanOrEqual(below.y);
});

test('the land of peoples lies across the states, and reservations last', async ({ page }) => {
  await open(page, '#t=1851-01-01&s=30&at=40.00,-104.00,4.00');
  const legend = page.getByText('Land indigener Völker');
  await expect(legend).toBeVisible();
  const names = (layer: string) =>
    page.evaluate(
      (id) =>
        (window.atlas?.map.queryRenderedFeatures({ layers: [id] }) ?? []).map(
          (f) => `${f.properties.name}`,
        ),
      layer,
    );
  await expect.poll(() => names('label-people')).toContain('Shoshone');
  await expect.poll(() => names('label-state')).not.toContain('Shoshone');

  const states = page.getByRole('button', { name: 'Staaten' });
  await states.click();
  await expect(legend).toBeHidden();
  await states.click();
  await expect(legend).toBeVisible();
  const seek = (when: number) => page.evaluate((d) => window.atlas?.clock.seek(d), when);
  await seek(day(1950, 1, 1));
  await expect(legend).toBeVisible();
  await seek(day(1700, 1, 1));
  await expect(legend).toBeHidden();
});

test('before Rome the land of peoples has its names, beside that of a state too', async ({
  page,
}) => {
  await open(page, '#t=-0299-06-01&s=400&at=41.60,14.00,5.90');
  await expect(page.getByText('Land von Völkern, Grenzen ungefähr')).toBeVisible();
  await expect(page.getByText('Land indigener Völker')).toHaveCount(0);
  const names = () =>
    page.evaluate(() =>
      (window.atlas?.map.queryRenderedFeatures({ layers: ['label-people'] }) ?? []).map(
        (f) => `${f.properties.name}`,
      ),
    );
  // The name of the Roman Republic lies on the middle of their land.
  await expect.poll(names, { timeout: 20_000 }).toContain('Samniten');
  await expect.poll(names).toContain('Umbrer');
});

test('islands of the Caribbean name the people or the power that held them', async ({ page }) => {
  await open(page, '#t=1640-06-01&s=9000&at=14.50,-61.50,5.60');
  const names = (layer: string) => () =>
    page.evaluate(
      (id) =>
        (window.atlas?.map.queryRenderedFeatures({ layers: [id] }) ?? []).map(
          (f) => `${f.properties.name}`,
        ),
      layer,
    );
  await expect.poll(names('label-people'), { timeout: 20_000 }).toContain('Kalinago');
  await expect.poll(names('label-state')).toContain('Guadeloupe (französisch)');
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
  // Time moves with the frames, and a machine without a graphics card needs seconds for one.
  await expect.poll(() => now(page), { timeout: 60_000 }).toBeGreaterThan(before + 0.2);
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

test('a story that arrives before the map does not leave a black page', async ({ page }) => {
  // The map starts with the next frame of the browser, so without frames it has to wait.
  await page.addInitScript(() => {
    const frame = window.requestAnimationFrame.bind(window);
    const held: FrameRequestCallback[] = [];
    let waits = true;
    window.requestAnimationFrame = (work) => (waits ? held.push(work) : frame(work));
    const watch = setInterval(() => {
      if (!document.querySelector('.story h2')) return;
      clearInterval(watch);
      waits = false;
      for (const work of held) frame(work);
    }, 20);
  });
  await open(page, '#story=ww2:how-the-war-began&lang=en');
  await expect(page.locator('.story h2')).toBeVisible();
  await expect(page.locator('.stage canvas').first()).toBeVisible();
  expect(problems).toEqual([]);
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

/** The dates between which the timeline is showing, both inclusive. */
const shown = (page: Page) =>
  page.evaluate(() => {
    const { start, end } = window.atlas?.window.get() ?? { start: 0, end: 0 };
    const iso = (t: number) => new Date(t * 86_400_000).toISOString().slice(0, 10);
    return `${iso(start)} ${iso(end - 0.01)}`;
  });

test('the time window can be chosen with buttons, in words and by date', async ({ page }) => {
  await open(page, '#t=1939-09-03&s=60&at=50.00,15.00,4.00');
  const label = page.getByRole('button', { name: /^Zeitfenster: / });
  await expect(label).toHaveText('2 Monate');
  await page.getByRole('button', { name: 'Längeres Zeitfenster' }).click();
  await expect(label).toHaveText('3 Monate');
  await page.getByRole('button', { name: 'Kürzeres Zeitfenster' }).click();
  await expect(label).toHaveText('1 Monat');

  await label.click();
  await page.getByRole('button', { name: 'Jahrzehnt', exact: true }).click();
  await expect.poll(() => shown(page)).toBe('1930-01-01 1939-12-31');
  await expect(page.getByLabel('Bis')).toHaveValue('Dez. 1939');
  await page.getByRole('button', { name: 'Zeitfenster danach' }).click();
  await expect.poll(() => shown(page)).toBe('1940-01-01 1949-12-31');
  // Whoever writes both dates into one field gets both.
  await page.getByLabel('Von').fill('1914–1918');
  await page.getByLabel('Von').press('Enter');
  await expect.poll(() => shown(page)).toBe('1914-01-01 1918-12-31');
  await page.getByLabel('Bis').fill('Mai 1915');
  await page.getByLabel('Bis').press('Enter');
  await expect.poll(() => shown(page)).toBe('1914-01-01 1915-05-31');
  // The needle stays inside of what can be seen.
  expect(await now(page)).toBeGreaterThan(day(1914, 1, 1));
  expect(await now(page)).toBeLessThan(day(1915, 6, 1));
  await page.keyboard.press('Escape');
  await expect(page.getByLabel('Von')).toBeHidden();
});

test('the frame on the strip changes the time window by hand', async ({ page }) => {
  await open(page, '#t=1648-10-24&s=3000000&at=50.00,15.00,3.00');
  const box = await page.getByRole('slider', { name: 'Zeitleiste' }).boundingBox();
  if (!box) throw new Error('There is no timeline');
  const drag = async (from: number, to: number, y: number) => {
    await page.mouse.move(from, y);
    await page.mouse.down();
    await page.mouse.move((from + to) / 2, y);
    await page.mouse.move(to, y);
    await page.mouse.up();
  };
  const strip = box.y + box.height - 15;
  const years = async () => (await shown(page)).split(' ').map((date) => Number.parseInt(date, 10));
  // The left handle: later beginning, same end.
  await drag(34, 800, strip);
  const [start = 0, end = 0] = await years();
  expect(start).toBeGreaterThan(800);
  expect(end).toBeGreaterThan(2020);
  expect(await now(page)).toBeCloseTo(day(1648, 10, 24), 0);
  // The frame itself: the needle moves through time together with it.
  await drag(950, 750, strip);
  expect((await years())[1]).toBeLessThan(1950);
  expect(await now(page)).toBeLessThan(day(1500, 1, 1));
  // The scale is pulled like paper.
  const before = await now(page);
  await drag(300, 700, box.y + box.height - 45);
  expect(await now(page)).toBeLessThan(before);
});

test('a click on the date lets you type another one', async ({ page }) => {
  await open(page, '#t=1939-09-03&s=60&at=50.00,15.00,4.00');
  const type = async (text: string) => {
    await page.getByRole('button', { name: 'Datum eingeben' }).click();
    await page.locator('input.date-main').fill(text);
    await page.keyboard.press('Enter');
  };
  await type('Napoleon');
  await expect(page.getByRole('alert')).toContainText('zwischen 3400\u00a0v. Chr. und 2026');
  await page.keyboard.press('Escape');
  await type('15. März 44 v. Chr.');
  await expect(page.locator('.date-main')).toContainText('15. März 44\u00a0v. Chr.');
  await type('1618–1648');
  await expect.poll(() => shown(page)).toBe('1618-01-01 1648-12-31');
  // One step with an arrow leads to the next month that can be seen.
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.date-main')).toContainText('Februar 1618');
});

test('whoever takes hold of the timeline on the start page explores', async ({ page }) => {
  await open(page);
  const box = await page.getByRole('slider', { name: 'Zeitleiste' }).boundingBox();
  if (!box) throw new Error('There is no timeline');
  await page.mouse.click(box.x + box.width * 0.9, box.y + box.height - 40);
  await expect(page.locator('.intro')).toHaveCount(0);
  await expect(page.locator('.date-main')).toContainText(/^14\d\d$/);
  await page.getByRole('button', { name: 'Kürzeres Zeitfenster' }).click();
  await expect(page.getByRole('button', { name: 'Zeitfenster: 3.000 Jahre' })).toBeVisible();
});

test('the scene of the Berlin Wall opens its crossings one after the other', async ({ page }) => {
  await open(page, '#r=event:fall-of-the-berlin-wall');
  const crossings = page.getByRole('region', { name: 'Übergänge' });
  await expect(crossings).toContainText('noch alle geschlossen', { timeout: 30_000 });
  await page.getByRole('button', { name: 'Szene abspielen' }).click();
  await page.getByRole('button', { name: 'Anhalten', exact: true }).click();

  // Half past midnight: the barrier in Bornholmer Straße has been up for an hour.
  await page.evaluate(() => window.atlas?.clock.seek(Date.UTC(1989, 10, 9, 23, 30) / 86_400_000));
  await expect(crossings).not.toContainText('noch alle geschlossen');
  await expect(crossings.getByRole('button').first()).toContainText('offen für alle');
  expect(problems).toEqual([]);
});

test('one can fly along to the Moon and get off again', async ({ page }) => {
  await open(page, '#r=milestone:apollo-11&fly=102:45:20');
  const instruments = page.getByRole('region', { name: 'Instrumente' });
  const log = page.getByRole('region', { name: 'Bordbuch' });
  await expect(instruments).toContainText('Landeanflug', { timeout: 60_000 });
  await expect(log.getByRole('button').first()).toContainText('Noch 60 Sekunden');
  await page.getByRole('button', { name: 'Abspielen', exact: true }).click();
  await expect(log).toContainText('Eagle steht auf dem Mond', { timeout: 60_000 });
  expect(await page.evaluate(() => location.hash)).toContain('fly=102:4');

  await instruments.getByRole('button', { name: 'Zurück zur Karte' }).click();
  await expect(instruments).toBeHidden();
  await expect(page.getByRole('navigation', { name: 'Ebenen' })).toBeVisible();
  expect(problems).toEqual([]);
});

test('the boats of the Titanic leave by the clock on board', async ({ page }) => {
  await open(page, '#r=event:sinking-of-the-titanic&fly=1:11:00');
  const rescue = page.getByRole('region', { name: 'Stand der Rettung' });
  // Boat 7 is the first to leave, at twenty to one, with 28 people.
  await expect(rescue).toContainText('2.180', { timeout: 90_000 });
  await expect(page.locator('.date')).toContainText('00:41 Bordzeit');
  await rescue.getByRole('button', { name: 'Boot 15' }).click();
  await expect(rescue).toContainText('68 von 65 Plätzen', { timeout: 30_000 });

  await rescue.getByRole('button', { name: 'Zurück zur Karte' }).click();
  await expect(rescue).toBeHidden();
  await expect(page.locator('.date')).not.toContainText('Bordzeit');
  expect(problems).toEqual([]);
});

test('the cholera in Soho can be followed from house to house', async ({ page }) => {
  await open(
    page,
    '#t=1855-04-23&s=36&at=51.5133,-0.1366,16&r=event:broad-street-cholera-outbreak',
  );
  const outbreak = page.getByRole('region', { name: 'Der Ausbruch' });
  await expect(outbreak).toBeVisible({ timeout: 90_000 });
  await outbreak.getByRole('button', { name: 'Welche Pumpe war am nächsten?' }).click();
  await expect(outbreak).toContainText('hat Snow selbst gezeichnet');
  await outbreak.getByRole('button', { name: 'Der Brunnen im Schnitt' }).click();
  const section = page.locator('figure.section');
  await expect(section).toContainText('6,5 m');
  await section.getByRole('button', { name: 'Schließen' }).click();
  await expect(section).toBeHidden();
  expect(problems).toEqual([]);
});

test('the fire of London burns by the calendar of its time', async ({ page }) => {
  await open(page, '#t=1666-09-12T12:00Z&s=9&at=51.5110,-0.0880,14.5');
  const fire = page.getByRole('region', { name: 'Der Brand' });
  await expect(fire).toBeVisible({ timeout: 90_000 });
  await expect(page.locator('.date-main')).toContainText('2. September 1666');
  await expect(page.locator('.date')).toContainText('alter Kalender');
  await expect(fire).toContainText('von 13.200 Häusern');
  // A witness takes the clock along.
  await fire.getByRole('button', { name: /Fluss Fleet/ }).click();
  await expect(fire).toContainText('wie ein Sturzbach');
  await expect(page.locator('.date-main')).toContainText('4. September 1666');
  const days = fire.getByRole('button', { name: 'Karte nach Tagen' });
  await days.click();
  await expect(days).toHaveAttribute('aria-pressed', 'true');
  expect(problems).toEqual([]);
});

test('Pompeii disappears hour by hour, and each light is a person', async ({ page }) => {
  await open(
    page,
    `#t=${encodeURIComponent('0079-08-24T17:00+00:58')}&s=9&at=40.7505,14.4885,15.4`,
  );
  const eruption = page.getByRole('region', { name: 'Der Ausbruch' });
  await expect(eruption).toBeVisible({ timeout: 90_000 });
  await expect(page.locator('.date')).toContainText('Ortszeit');
  await expect(eruption).toContainText('0,8 m');
  // A place takes the map along, an hour the clock.
  await eruption.getByRole('button', { name: /Garten der Flüchtlinge/ }).click();
  await expect(eruption).toContainText('13 Menschen');
  await eruption.getByRole('button', { name: /Die tödliche Glutwolke/ }).click();
  await expect(page.locator('.date')).toContainText('07:30');
  await expect(eruption).toContainText('Die Wolke ist zusammengefallen');
  const finds = eruption.getByRole('button', { name: 'Wo Menschen gefunden wurden' });
  await finds.click();
  await expect(finds).toHaveAttribute('aria-pressed', 'true');
  expect(problems).toEqual([]);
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
  for (const [story, words] of [
    ['americas:the-way-west', 'Land indigener Völker'],
    ['fire:london-burns', 'Ein Dach je gezähltem Haus'],
    ['pompeii:the-last-day', 'Ein Licht steht für einen gefundenen Menschen'],
  ] as const)
    test(`the legend does not cover the buttons of ${story}`, async ({ page }) => {
      await open(page, `#story=${story}`);
      const legend = page.getByText(words);
      await expect(legend).toBeVisible({ timeout: 90_000 });
      const line = await legend.boundingBox();
      const buttons = await page.locator('.story .actions').boundingBox();
      if (!line || !buttons) throw new Error('The story or its legend is missing');
      expect(buttons.y + buttons.height).toBeLessThanOrEqual(line.y);
    });
  test('a story keeps clear of its legend from the first moment', async ({ page }) => {
    // A slow computer reports sizes late. Here it never does, so the first moment stays.
    await page.addInitScript(() => {
      const observe = ResizeObserver.prototype.observe;
      ResizeObserver.prototype.observe = function (target, options) {
        if (!target.classList.contains('legend')) observe.call(this, target, options);
      };
    });
    await open(page, '#story=pompeii:the-last-day');
    const legend = page.locator('.legend');
    await expect(legend).toBeVisible({ timeout: 90_000 });
    const line = await legend.boundingBox();
    const buttons = await page.locator('.story .actions').boundingBox();
    if (!line || !buttons) throw new Error('The story or its legend is missing');
    expect(buttons.y + buttons.height).toBeLessThanOrEqual(line.y);
  });
  test('two fingers change the time window, and the panel fits', async ({ page }) => {
    await open(page, '#t=1939-09-03&s=60&at=50.00,15.00,4.00');
    const box = await page.getByRole('slider', { name: 'Zeitleiste' }).boundingBox();
    if (!box) throw new Error('There is no timeline');
    const touch = await page.context().newCDPSession(page);
    const fingers = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...xs: number[]) =>
      touch.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: xs.map((x, id) => ({ x, y: box.y + 30, id })),
      });
    await fingers('touchStart', 170);
    await fingers('touchStart', 170, 220);
    await fingers('touchMove', 145, 245);
    await fingers('touchEnd');
    await expect(page.getByRole('button', { name: 'Zeitfenster: 1 Monat' })).toBeVisible();
    expect(await now(page)).toBeCloseTo(day(1939, 9, 3), 0);
    await page.getByRole('button', { name: /^Zeitfenster: / }).click();
    const panel = await page.locator('.panel').boundingBox();
    expect(panel?.x).toBeGreaterThanOrEqual(0);
    expect((panel?.x ?? 0) + (panel?.width ?? 999)).toBeLessThanOrEqual(390);
    await page.locator('.panel').getByLabel('Tempo').selectOption('7');
    await expect(page.locator('.panel').getByLabel('Tempo')).toHaveValue('7');
  });
});
