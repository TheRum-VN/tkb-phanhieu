import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const url=process.env.TKB_TEST_URL||'http://127.0.0.1:8799';
assert(['127.0.0.1','localhost'].includes(new URL(url).hostname),'Only use a local synthetic test server');
const browser=await chromium.launch({headless:true,channel:process.env.TKB_BROWSER_CHANNEL||'msedge'});
try {
  const page=await browser.newPage(),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/api/session',async route=>{await new Promise(resolve=>setTimeout(resolve,500));await route.continue();},{times:1});
  await page.goto(url);
  await page.locator('#guest-header [data-action="login"]').click();
  await page.waitForFunction(()=>document.querySelector('#connection')?.title==='Đã kết nối');
  assert(await page.locator('#modal').isVisible(),'Initial guest refresh must keep the login form open');
  await page.locator('#modal [data-action="close"]').first().click();
  const session=await(await page.request.get(`${url}/api/session`)).json();
  if(session.setup_required) {
    const token=(await readFile('.dev.vars','utf8')).match(/^TKB_SETUP_TOKEN\s*=\s*["']?([^\r\n"']+)/m)?.[1];
    assert(token,'Set TKB_SETUP_TOKEN in .dev.vars');
    await page.locator('#setup-button').click();
    await page.locator('#setup-token').fill(token);
    await page.locator('#school').fill('Không gian kiểm thử Cloudflare');
    await page.locator('#manager-name').fill('Quản lý kiểm thử');
    await page.locator('#password').fill('ui-acceptance-only-123');
    await page.locator('#setup-form [type="submit"]').click();
    await page.locator('#import-form').waitFor();
    await page.locator('#import-form input[type="file"]').setInputFiles('tests/cloudflare/fixtures/synthetic.xlsx');
    await page.locator('#import-form [type="submit"]').click();
    await page.locator('.excel-timetable').waitFor();
    await page.locator('#auth-button').click();
  } else assert.equal(session.school,'Không gian kiểm thử Cloudflare','Use an isolated Cloudflare test database');
  await page.locator('#guest-header').waitFor();
  assert.deepEqual(errors,[]);
  console.log('Cloudflare bootstrap UI, secret field, Excel upload and guest view passed.');
} finally { await browser.close(); }
