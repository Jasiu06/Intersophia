async page => {
  const view = 'faq:kim-jestesmy';
  const items = ['question', 'answer'].map((which, index) => ({
    id: index + 1, view, target: view + ':' + which, created_at: 1797500000,
    comment: 'Wątek ' + which, author: 'Konto syntetyczne', path: '/o-nas/#kim-jestesmy',
  }));
  const thread = closed => ({ closed, has_replies: false, replies: [], can_close: true, publication: { state: 'new' } });
  let releaseClose, seenClose;
  const closeStarted = new Promise(resolve => { seenClose = resolve; });
  const heldClose = new Promise(resolve => { releaseClose = resolve; });
  await page.route(url => url.pathname === '/panel' && url.searchParams.has('widok'), async route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get('widok') === 'sesja-adnotacji') return route.fulfill({ json: { annotations: true, csrf: 'synthetic' } });
    if (params.get('widok') !== 'adnotacje') return route.continue();
    if (params.has('obraz')) return route.fulfill({ status: 404 });
    if (!params.has('watek')) return route.fulfill({ json: { items } });
    if (route.request().method() === 'GET') return route.fulfill({ json: thread(false) });
    if (params.get('watek') !== '1' || !route.request().postData().includes('close')) {
      throw new Error('Unexpected discussion write');
    }
    seenClose();
    await heldClose;
    return route.fulfill({ json: thread(true) });
  });
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto(new URL('/o-nas/?thread-marker-test=' + Date.now() + '#kim-jestesmy', page.url()).href);
  await page.locator('[data-toggle]').click({ timeout: 8000 });
  const markers = page.locator('.annotations-markers button');
  const library = page.locator('dialog[data-library]');
  await markers.first().click({ timeout: 8000 });
  await library.locator('[data-close-thread]').click({ timeout: 5000 });
  await Promise.race([closeStarted, new Promise((_, reject) => setTimeout(() => reject(new Error('Close did not reach fixture')), 5000))]);
  try {
    await library.locator('[data-close-direct]').click({ timeout: 5000 });
    await library.waitFor({ state: 'hidden' });
    await markers.nth(1).click({ timeout: 5000 });
    await library.getByText('Wątek answer', { exact: true }).waitFor();
    await library.locator('[data-close-thread]').waitFor({ state: 'visible', timeout: 5000 });
    const oldMarker = await markers.nth(1).elementHandle();
    const before = await library.boundingBox();
    releaseClose();
    await page.waitForFunction(() => document.querySelectorAll('.annotations-markers button').length === 1);
    const oldMarkerConnected = await oldMarker.evaluate(node => node.isConnected);
    await markers.first().waitFor({ state: 'visible', timeout: 5000 });
    const liveMarker = await markers.first().boundingBox();
    await page.evaluate(() => window.dispatchEvent(new Event('resize')));
    const after = await library.boundingBox();
    const stillOnThread = await library.locator('[data-comment]').textContent() === 'Wątek answer';
    if (!before || !after || !liveMarker || oldMarkerConnected || !stillOnThread || Math.abs(after.y - liveMarker.y) > 2) {
      throw new Error('The active discussion lost its anchor: ' + JSON.stringify({ before, after, liveMarker }));
    }
    return 'OK: the active discussion follows its rebuilt marker';
  } finally {
    releaseClose();
  }
}
