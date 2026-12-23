import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
import { createClient } from '@libsql/client';
import { chromium } from 'playwright';
import { createDatabase } from '../../server/libsql.mjs';
import { createVercelHandler } from '../../server/vercel.mjs';
import { issueUploadToken } from '../../server/blob.mjs';
import { migrate } from '../../server/migrate.mjs';
import { localServer } from '../../server/http.mjs';

test('Vercel browser uploads directly through Blob SDK and publishes the timetable',{skip:!process.env.TKB_BROWSER_CHANNEL},async()=>{
  const client=createClient({url:':memory:'});await migrate(client);const db=createDatabase(client),objects=new Map();
  const token='vercel_blob_rw_teststore_test-secret-not-for-production',setup='test-only-bootstrap-secret-at-least-32-chars';
  const store={
    async put(key,raw){objects.set(key,new Uint8Array(raw));},
    async get(key){const raw=objects.get(key);return raw?{size:raw.length,body:new Blob([raw]).stream(),arrayBuffer:async()=>raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength)}:null;},
    async delete(key){objects.delete(key);}
  };
  const server=localServer(createVercelHandler(()=>({DB:db,WORKBOOKS:store,TKB_SETUP_TOKEN:setup,ISSUE_UPLOAD_TOKEN:options=>issueUploadToken(token,options)})));
  server.listen(0,'127.0.0.1');await once(server,'listening');const url=`http://127.0.0.1:${server.address().port}`;
  const browser=await chromium.launch({headless:true,channel:process.env.TKB_BROWSER_CHANNEL});
  try {
    const page=await browser.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
    let uploadCount=0;
    await page.route(/^https:\/\/vercel\.com\/api\/blob(?:\/|\?)/,async route=>{
      const request=route.request(),pathname=new URL(request.url()).searchParams.get('pathname');
      assert.match(pathname,/^uploads\/[a-f0-9-]+\.xlsx$/);
      assert.match(request.headers().authorization,/Bearer vercel_blob_client_/);
      const bytes=request.postDataBuffer();assert(bytes?.length);objects.set(pathname,new Uint8Array(bytes));uploadCount++;
      await route.fulfill({status:200,contentType:'application/json',headers:{'Access-Control-Allow-Origin':url},body:JSON.stringify({url:`https://teststore.private.blob.vercel-storage.com/${pathname}`,downloadUrl:`https://teststore.private.blob.vercel-storage.com/${pathname}?download=1`,pathname,contentType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',contentDisposition:'attachment'})});
    });
    await page.goto(url);await page.locator('#setup-button').waitFor();await page.locator('#setup-button').click();
    await page.locator('#setup-token').fill(setup);await page.locator('#school').fill('Không gian kiểm thử Vercel');await page.locator('#manager-name').fill('Quản lý kiểm thử');await page.locator('#password').fill('test-browser-password-123');
    await page.locator('#setup-form [type="submit"]').click();await page.locator('#import-form').waitFor();
    await page.locator('#excel-file').setInputFiles('tests/cloudflare/fixtures/synthetic.xlsx');
    await page.locator('#import-form [type="submit"]').click();
    await page.waitForFunction(()=>document.querySelector('.excel-timetable')||!document.querySelector('#form-error')?.classList.contains('hidden'));
    assert.equal(await page.locator('#form-error:not(.hidden)').count(),0,await page.locator('#form-error').textContent().catch(()=>''));
    await page.locator('.excel-timetable').waitFor();
    assert.equal(uploadCount,1);const published=await db.prepare('SELECT * FROM versions WHERE id=1').first();assert(published);
    const original=new Uint8Array(await readFile('tests/cloudflare/fixtures/synthetic.xlsx'));assert.deepEqual(objects.get(published.workbook_key),original);
    assert.equal([...objects.keys()].filter(key=>key.startsWith('uploads/')).length,0);
    const download=await page.request.get(url+'/api/export');assert.deepEqual(new Uint8Array(await download.body()),original);
    await page.setViewportSize({width:375,height:812});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.deepEqual(errors,[]);
  } finally {await browser.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));client.close();}
});
