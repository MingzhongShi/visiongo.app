const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const siteUrl = process.env.SITE_URL || 'http://127.0.0.1:3001';
const qaDir = process.env.QA_DIR || '/tmp/visiongo-qa';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
const page = await context.newPage();
const errors = [];
page.on('pageerror', error => errors.push(error.message));
page.on('console', message => { if (message.type() === 'error' && /Hydration|Minified React|hydrated/.test(message.text())) errors.push(message.text()); });
await page.route('**/api/auth/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(route.request().url().endsWith('/config') ? { googleClientId: null, githubClientId: null } : { user: null }) }));
let mode = 'error';
const smokeAsset = (id, name, platform, variant, kind = 'package') => ({ id, name, platform, arch: 'x64', kind, variant, size: 1048576, downloadUrl: `/api/download/visionagent/${id}`, browserUrl: `https://github.com/MingzhongShi/VisionAgent-Releases/releases/download/v1.0/${name}` });
await page.route('**/api/releases?*', route => route.fulfill({ status: mode === 'error' ? 503 : 200, contentType: 'application/json', body: JSON.stringify({ success: mode !== 'error', releases: mode === 'empty' ? [] : [{ product: 'visionagent', version: 'v1.0', name: 'Test release', publishedAt: '2026-10-14T00:00:00Z', description: '# Test release notes', prerelease: false, assets: [smokeAsset('41', 'VisionAgent-1.0-linux-x86_64-cpu.tar.gz', 'linux', 'cpu'), smokeAsset('42', 'VisionAgent-1.0-linux-x86_64-gpu.tar.gz', 'linux', 'gpu'), smokeAsset('43', 'VisionAgent-Setup-1.0-cpu.exe', 'windows', 'cpu'), smokeAsset('44', 'VisionAgent-inference-cuda12.6-linux-x86_64.tar.gz', 'linux', undefined, 'inference')] }] }) }));
let contactStatus = 503;
const submissions = [];
await page.route('**/api/contact', async route => {
  submissions.push(route.request().postDataJSON());
  await route.fulfill({ status: contactStatus, contentType: 'application/json', body: JSON.stringify(contactStatus === 503 ? { error: 'Storage unavailable. Retry later.' } : { success: true, referenceId: 'VG-browser-test' }) });
});
fs.mkdirSync(qaDir, { recursive: true });
try {
  for (const width of [375, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto(`${siteUrl}/zh`);
    await page.getByRole('heading', { level: 1 }).waitFor();
    await page.waitForFunction(() => document.querySelector('img')?.complete);
    assert.ok(await page.getByRole('link', { name: '下载 VisionAgent', exact: true }).isVisible());
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `overflow at ${width}`);
    await page.screenshot({ path: `${qaDir}/home-zh-${width}.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole('button', { name: '预约产品演示' }).click();
  const dialog = page.getByRole('dialog'); await dialog.waitFor();
  assert.ok(await dialog.evaluate(el => el.contains(document.activeElement)));
  await page.keyboard.press('Shift+Tab'); assert.ok(await dialog.evaluate(el => el.contains(document.activeElement)));
  await page.keyboard.press('Escape'); assert.equal(await dialog.count(), 0);
  await page.getByRole('link', { name: '快速开始', exact: true }).first().click();
  await page.getByRole('heading', { name: '快速开始', exact: true }).waitFor();
  assert.equal(new URL(page.url()).pathname, '/zh/developers'); assert.equal(new URL(page.url()).hash, '#quickstart');
  await page.goto(`${siteUrl}/zh/resources`);
  await page.getByRole('link', { name: /开始使用 VisionStudio 与 VisionRuntime/ }).click();
  await page.getByRole('heading', { level: 1, name: '开始使用 VisionStudio 与 VisionRuntime' }).waitFor();
  assert.equal(new URL(page.url()).pathname, '/zh/resources/getting-started');
  await page.reload(); await page.getByRole('heading', { level: 1, name: '开始使用 VisionStudio 与 VisionRuntime' }).waitFor();
  await page.goBack(); await page.getByRole('heading', { level: 1, name: '工程资源与指南' }).waitFor();
  await page.goto(`${siteUrl}/zh/downloads`);
  await page.getByText('暂时无法获取发行版本，请重试。').first().waitFor();
  mode = 'ready'; await page.getByRole('button', { name: '重新加载' }).first().click();
  await page.getByRole('combobox').first().waitFor();
  const card = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'VisionAgent', exact: true }) });
  await card.getByRole('button', { name: 'Linux', exact: true }).click();
  // Two candidates (CPU and GPU): nothing is preselected.
  assert.equal(await card.getByRole('link', { name: '下载所选安装包' }).count(), 0);
  await card.getByRole('button', { name: 'GPU 版（NVIDIA 显卡）' }).click();
  assert.equal(await card.getByRole('link', { name: '下载所选安装包' }).getAttribute('href'), '/api/download/visionagent/42');
  await card.getByRole('button', { name: '版本说明与历史版本' }).click();
  await page.getByRole('dialog').waitFor(); await page.keyboard.press('Escape'); assert.equal(await page.getByRole('dialog').count(), 0);
  mode = 'empty'; await page.reload(); await page.getByText('当前通道暂无已发布版本。').first().waitFor();
  await page.goto(`${siteUrl}/zh/contact`);
  await page.getByLabel('姓名 *', { exact: true }).fill('Test Engineer');
  await page.getByLabel('邮箱 *', { exact: true }).fill('engineer@example.com');
  await page.getByLabel('项目描述 *', { exact: true }).fill('Test inquiry for browser QA.');
  await page.getByRole('button', { name: '提交工程咨询' }).click(); await page.getByRole('alert').waitFor();
  assert.equal(await page.getByText('咨询已保存', { exact: true }).count(), 0);
  contactStatus = 201; await page.getByRole('button', { name: '提交工程咨询' }).click();
  await page.getByRole('heading', { name: '咨询已保存' }).waitFor();
  assert.equal(submissions.length, 2); assert.equal(submissions[0].submissionId, submissions[1].submissionId);
  await page.goto(`${siteUrl}/zh/unknown`); await page.getByRole('heading', { name: '页面不存在' }).waitFor();
  await page.goto(`${siteUrl}/`); await page.getByRole('heading', { level: 1 }).waitFor();
  await page.getByTitle('Switch Language / 切换语言').click(); await page.getByRole('button', { name: '简体中文' }).click();
  await page.getByRole('heading', { level: 1, name: /构建、调试并部署/ }).waitFor(); assert.equal(new URL(page.url()).pathname, '/zh');
  await page.goBack(); await page.getByRole('heading', { level: 1, name: /Build, debug and deploy/ }).waitFor();
  // Skip link moves focus into <main>, also when used twice; client navigation focuses the new page's heading.
  await page.goto(`${siteUrl}/zh/about`); await page.getByRole('heading', { level: 1 }).waitFor();
  await page.keyboard.press('Tab'); assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('href')), '#main-content');
  await page.keyboard.press('Enter'); await page.waitForFunction(() => document.activeElement?.id === 'main-content');
  await page.locator('a[href="#main-content"]').focus(); await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.activeElement?.id === 'main-content');
  await page.getByRole('link', { name: '隐私政策' }).first().click();
  await page.waitForFunction(() => document.activeElement?.tagName === 'H1');
  // Phones see the first cards of long home-page lists and can expand the rest.
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto(`${siteUrl}/zh`); await page.getByRole('heading', { level: 1 }).waitFor();
  const more = page.getByRole('button', { name: '查看更多' }).first();
  assert.equal(await more.getAttribute('aria-expanded'), 'false'); await more.click();
  assert.equal(await page.getByRole('button', { name: '收起' }).first().getAttribute('aria-expanded'), 'true');
  await page.setViewportSize({ width: 1440, height: 1000 });
  // Prerendered pages hydrate without React #418 for both colour schemes and a saved theme.
  for (const [colorScheme, saved] of [['light', null], ['dark', null], ['dark', 'light'], ['light', 'dark']]) {
    const themed = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', colorScheme });
    if (saved) await themed.addInitScript(value => { try { localStorage.setItem('visiongo_theme', value); } catch {} }, saved);
    const themedPage = await themed.newPage();
    themedPage.on('pageerror', error => errors.push(`${colorScheme}/${saved}: ${error.message}`));
    themedPage.on('console', message => { if (message.type() === 'error' && /Hydration|Minified React|hydrated|#418/.test(message.text())) errors.push(`${colorScheme}/${saved}: ${message.text()}`); });
    await themedPage.route('**/api/auth/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ user: null }) }));
    for (const pathname of ['/', '/zh', '/zh/solutions', '/products/visionstudio']) {
      await themedPage.goto(`${siteUrl}${pathname}`); await themedPage.getByRole('heading', { level: 1 }).waitFor();
      await themedPage.waitForLoadState('networkidle');
      const expectDark = (saved || colorScheme) === 'dark';
      assert.equal(await themedPage.evaluate(() => document.documentElement.classList.contains('dark')), expectDark, `${pathname} ${colorScheme}/${saved}: theme`);
    }
    await themed.close();
  }
  assert.deepEqual(errors, []);
  console.log('Browser smoke passed: four responsive widths, localized navigation, article refresh/back, dialogs, download states/package selection, contact retry and 404.');
} finally { await browser.close(); }
