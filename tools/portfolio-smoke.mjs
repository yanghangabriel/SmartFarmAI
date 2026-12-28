import assert from 'node:assert/strict';
import process from 'node:process';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL ?? 'msedge',
});
try {
  for (const width of [1440, 375]) {
    const page = await browser.newPage({
      viewport: { width, height: 900 },
      reducedMotion: width === 375 ? 'reduce' : 'no-preference',
    });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (['error', 'warning'].includes(m.type())) errors.push(m.text());
    });
    page.on('request', (r) => {
      if (!r.url().startsWith('http://localhost:5173/SmartFarmAI/'))
        errors.push(r.url());
    });
    page.setDefaultTimeout(5000);
    await page.goto('http://localhost:5173/SmartFarmAI/');
    const $ = (selector) => page.locator(selector);
    const press = (name) =>
      page.getByRole('button', { name, exact: true }).click();
    const check = async (selector, value) =>
      assert.ok(
        (await $(selector).innerText()).includes(value),
        selector + ' missing ' + value,
      );
    await $('.graph .recharts-surface').first().waitFor();
    await check('.temperature', '24.6°C');
    if (width === 375) {
      await press('Open navigation');
      await page.keyboard.press('Escape');
      await press('Open navigation');
    }
    await $('nav a[href="#demo"]').click();
    await page.waitForURL('**/#demo');
    for (const selector of [
      '.metrics button',
      '.ranges button',
      '.diagram button',
    ]) {
      for (const el of await $(selector).all()) {
        await el.click();
        assert.equal(await el.getAttribute('aria-pressed'), 'true');
        if (selector.includes('diagram'))
          await check('.detail', await el.innerText());
      }
    }
    await $('.graph .plot').hover();
    await $('.graph .recharts-tooltip-wrapper').waitFor({ state: 'visible' });
    await press('Simulate heat event');
    await page.getByText('Acknowledge alert', { exact: true }).waitFor();
    await check('.notice', '34°C');
    await check('.humidity', '57%');
    await check('.response', '4°C above');
    await check('.graph h3', 'Temperature');
    await $('.scenario a').click();
    await press('View supporting data');
    await check('.evidence ul', '12:45 UTC · 34°C');
    for (const el of await $('.questions button').all()) {
      await el.click();
      await check('.response', await el.innerText());
      await check('.response', '34°C');
    }
    await press('View supporting data');
    await press('Acknowledge alert');
    await check('.notice', 'Acknowledged');
    await press('Simulate recovery');
    await check('.notice', 'resolved');
    await check('.response', '27°C');
    await check('.temperature', '27°C');
    await press('Reset scenario');
    await check('.metrics', '24.6');
    await press('Simulate heat event');
    if (width === 1440) await press('Skip to peak');
    await press('Reset simulation');
    for (const link of [
      'footer a:last-child',
      '.insight',
      '.mast .btn',
      '.hero .outline',
      '.hero .lime',
    ]) {
      const target = await $(link).getAttribute('href');
      await $(link).click();
      await page.waitForURL('**/' + target);
    }
    assert.equal(
      await page.evaluate(
        () => globalThis.document.documentElement.scrollWidth,
      ),
      width,
    );
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
}
