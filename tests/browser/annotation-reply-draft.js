// Open the site with Playwright CLI, then run-code --filename tests/browser/annotation-reply-draft.js.
async page => {
  const origin = new URL(page.url()).origin;
  const item = {
    id: 41, view: 'faq:kim-jestesmy', target: 'faq:kim-jestesmy:question',
    created_at: 1797500000, comment: 'Próba szkicu', path: '/o-nas/#kim-jestesmy', author: 'Konto testowe',
  };
  const makeThread = comments => ({
    closed: false, can_close: true, has_replies: comments.length > 0, publication: { state: 'new' },
    replies: comments.map(comment => ({ author: 'Konto testowe', created_at: 1797500000, comment })),
  });
  const first = 'Pierwsza odpowiedź';
  const second = 'Kolejny szkic';
  const posted = [];
  let releaseFirst;
  const waitingForFirstResponse = new Promise(resolve => { releaseFirst = resolve; });

  await page.route(url => url.pathname === '/panel' && url.searchParams.has('widok'), async route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get('widok') === 'sesja-adnotacji') {
      return route.fulfill({ json: { annotations: true, csrf: 'synthetic' } });
    }
    if (params.get('widok') !== 'adnotacje') return route.continue();
    if (params.has('obraz')) return route.fulfill({ status: 404 });
    if (!params.has('watek')) return route.fulfill({ json: { items: [item] } });
    if (route.request().method() === 'GET') return route.fulfill({ json: makeThread([]) });

    const request = route.request();
    posted.push(request.postData());
    if (posted.length === 1) {
      await waitingForFirstResponse;
      return route.fulfill({ json: makeThread([first]) });
    }
    return route.fulfill({ json: makeThread([first, second]) });
  });

  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto(origin + '/o-nas/?reply-draft-test=' + Date.now() + '#kim-jestesmy');
  await page.locator('[data-toggle]').click({ timeout: 8000 });
  await page.locator('.annotations-markers button').first().click({ timeout: 8000 });

  const form = page.locator('[data-reply-form]');
  const input = form.locator('textarea');
  const submit = form.getByRole('button', { name: 'Odpowiedz' });
  const replies = page.locator('[data-replies]');
  await input.fill(first);
  await submit.click();
  await input.fill(second);
  releaseFirst();
  await replies.getByText(first, { exact: true }).waitFor({ timeout: 5000 });
  if ((await input.inputValue()) !== second) {
    throw new Error('The reply confirmation cleared the next draft.');
  }
  await submit.click();
  await replies.getByText(second, { exact: true }).waitFor({ timeout: 5000 });
  if ((await input.inputValue()) !== '') throw new Error('The confirmed draft was not cleared.');
  if (posted.length !== 2 || !posted[0].includes(first) || !posted[1].includes(second)) {
    throw new Error('Replies were not submitted in order.');
  }
  return 'OK: delayed confirmation preserves the next draft, and the next confirmation clears it';
}
