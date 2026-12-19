// Open the site with Playwright CLI, then run-code --filename tests/browser/annotation-keyboard.js.
async page => {
  const origin = new URL(page.url()).origin;
  await page.route(url => url.pathname === '/panel' && url.searchParams.has('widok'), route => {
    const view = new URL(route.request().url()).searchParams.get('widok');
    if (view === 'sesja-adnotacji') return route.fulfill({ json: { annotations: true, csrf: 'synthetic' } });
    if (view === 'adnotacje') return route.fulfill({ json: { items: [] } });
    return route.continue();
  });
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto(origin + '/o-nas/?keyboard-test=' + Date.now() + '#kim-jestesmy');
  const toggle = page.locator('[data-toggle]');
  const add = page.locator('[data-add]');
  await toggle.click();
  await page.keyboard.press('Tab');
  if (!await page.locator('#annotation-filter').evaluate(node => node === document.activeElement)) {
    throw new Error('Tab did not cycle back to the first annotation control.');
  }
  await page.keyboard.press('Shift+Tab');
  if (!await toggle.evaluate(node => node === document.activeElement)) {
    throw new Error('Shift+Tab did not cycle to the last annotation control.');
  }

  await add.click();
  await page.keyboard.press('Escape');
  if (!await add.evaluate(node => node === document.activeElement)) {
    throw new Error('Cancelling selection did not restore focus.');
  }
  await add.click();
  await page.keyboard.press('ArrowDown');
  await page.locator('.annotations-outline').waitFor({ state: 'visible' });
  await page.keyboard.press('Enter');
  const draft = page.locator('dialog[aria-labelledby=annotations-title]');
  await draft.waitFor({ state: 'visible' });
  if (!await draft.getAttribute('data-annotation-target')) throw new Error('Enter did not select the indicated element.');
  await page.keyboard.press('Escape');
  await draft.waitFor({ state: 'hidden' });
  return 'OK: annotation focus cycle, keyboard selection and cancellation';
}
