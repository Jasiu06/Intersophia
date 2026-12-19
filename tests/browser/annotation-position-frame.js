async page => {
  const view = 'faq:kim-jestesmy';
  const base = new URL(page.url()).origin;
  const items = Array.from({ length: 60 }, (_, index) => ({
    id: index + 1, view, target: view + ':' + (index % 2 === 0 ? 'question' : 'answer'),
    created_at: 1797500000, author: 'Konto testowe', comment: 'Próba ' + index, path: '/o-nas/#kim-jestesmy',
  }));
  await page.route(url => url.pathname === '/panel' && url.searchParams.has('widok'), async route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get('widok') === 'sesja-adnotacji') return route.fulfill({ json: { annotations: true, csrf: 'synthetic' } });
    if (params.get('widok') !== 'adnotacje') return route.continue();
    if (params.has('obraz')) return route.fulfill({ status: 404 });
    if (params.has('watek')) return route.fulfill({ json: { closed: false, replies: [], has_replies: false,
      can_close: true, publication: { state: 'new' } } });
    return route.fulfill({ json: { items } });
  });
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto(base + '/o-nas/?position-measure=' + Date.now() + '#kim-jestesmy');
  await page.locator('[data-toggle]').click({ timeout: 8000 });
  await page.locator('.annotations-markers button').first().click({ timeout: 8000 });
  const discussion = page.locator('dialog[data-library]');
  await discussion.getByText('Brak odpowiedzi.').waitFor();
  const result = await page.evaluate(async () => {
    const frames = 12;
    const eventsPerFrame = 8;
    const library = document.querySelector('dialog[data-library]');
    const pageEvents = ['scroll', 'resize'];
    const setProperty = CSSStyleDeclaration.prototype.setProperty;
    const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve));
    const rounds = [];
    let placements = 0;
    CSSStyleDeclaration.prototype.setProperty = function (property, value, priority) {
      if (this === library.style && property === '--thread-left') placements++;
      return setProperty.call(this, property, value, priority);
    };
    try {
      for (let round = 0; round < 3; round++) {
        placements = 0;
        let syncMs = 0;
        for (let frame = 0; frame < frames; frame++) {
          await nextFrame();
          const start = performance.now();
          for (let event = 0; event < eventsPerFrame; event++) {
            window.dispatchEvent(new Event(pageEvents[event % pageEvents.length]));
          }
          syncMs += performance.now() - start;
        }
        await nextFrame();
        await nextFrame();
        rounds.push({ events: frames * eventsPerFrame, placements, syncMs: Number(syncMs.toFixed(2)) });
      }
      return rounds;
    } finally {
      CSSStyleDeclaration.prototype.setProperty = setProperty;
    }
  });
  if (result.some(round => round.placements < 1 || round.placements > 13)) {
    throw new Error('Expected at most one placement per frame: ' + JSON.stringify(result));
  }
  return 'OK: grouped discussion placements ' + JSON.stringify({ entries: items.length, results: result });
}
