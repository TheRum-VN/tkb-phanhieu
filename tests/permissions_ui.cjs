// Run against tests/prepare_ui.py only: all writes use isolated synthetic data.
const {chromium} = require(process.env.TKB_PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const path = require('node:path');

(async()=>{
  const browser=await chromium.launch({headless:true,channel:'msedge'});
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  const errors=[];
  page.on('pageerror', error=>errors.push(error.message));
  const username='permission-'+Date.now();
  const password='permission-test-only-123';
  const url=process.env.TKB_TEST_URL || 'http://127.0.0.1:8090';
  assert(['127.0.0.1','localhost'].includes(new URL(url).hostname),'UI tests only run on a local test server');
  const action=name=>page.locator(`[data-action="${name}"]`).first();
  const authenticate=async(user,pass)=>{
    await page.locator('#guest-header [data-action="login"]').click();
    await page.fill('#username',user);await page.fill('#password',pass);
    await page.locator('#login-form [type="submit"]').click();
    await page.locator('#modal').waitFor({state:'hidden'});
    await page.locator('.draft-toolbar').waitFor();
  };
  const logout=async()=>{
    await page.locator('#auth-button').click();
    await page.locator('#guest-header').waitFor();
    assert(await page.locator('.sidebar').isHidden());
    assert.equal(await page.locator('.draft-toolbar').count(),0);
  };
  try {
    await page.goto(url+'/#users');
    await page.locator('.excel-timetable').waitFor();
    assert(await page.locator('.sidebar').isHidden());
    assert(page.url().endsWith('#schedule'));
    for(const width of [375,1440]) {
      await page.setViewportSize({width,height:900});
      assert(await page.locator('.main-shell').evaluate(el=>el.getBoundingClientRect().left===0));
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.screenshot({path:path.join(__dirname,'artifacts',`permissions-guest-${width}.png`)});
    }
    await authenticate('thanhkthp2','ui-acceptance-only-123');
    await page.locator('#users-nav').click();
    await action('create-user').click();
    await page.fill('#account-name','Tài khoản kiểm thử');
    await page.fill('#account-username',username);await page.fill('#account-password',password);
    assert.equal(await page.locator('#account-role').inputValue(),'teacher','New accounts default to teacher');
    await page.selectOption('#account-role','manager');
    await page.locator('#account-form [type="submit"]').click();
    await page.locator('#modal').waitFor({state:'hidden'});
    let row=page.locator('.account-row').filter({hasText:username});
    await row.waitFor();
    await row.locator('[data-action="edit-user"]').click();
    assert.equal(await page.locator('#account-role').inputValue(),'manager','Edit form shows the saved role');
    await page.fill('#account-name','Tên đã chỉnh sửa');
    await page.selectOption('#account-role','teacher');
    await page.locator('#account-form [type="submit"]').click();
    await page.locator('#modal').waitFor({state:'hidden'});
    await page.waitForFunction(name=>[...document.querySelectorAll('.account-row')].some(el=>el.textContent.includes(name)), 'Tên đã chỉnh sửa');
    await page.waitForFunction(name=>[...document.querySelectorAll('.account-row')].find(el=>el.textContent.includes(name))?.textContent.includes('Giáo viên'), username);
    await page.screenshot({path:path.join(__dirname,'artifacts','permissions-superadmin.png')});
    await page.setViewportSize({width:375,height:812});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Account management fits mobile screens');
    await row.locator('[data-action="edit-user"]').click();
    assert.equal(await page.locator('#account-role').inputValue(),'teacher');
    await page.fill('#account-password',password+'-reset');
    await page.locator('#account-form [type="submit"]').click();
    await page.locator('#modal').waitFor({state:'hidden'});
    await page.screenshot({path:path.join(__dirname,'artifacts','permissions-accounts-mobile.png')});
    await page.setViewportSize({width:1440,height:1000});
    const users=await (await page.request.get(url+'/api/users')).json();
    const user=users.users.find(item=>item.username===username);
    const rootContext=await browser.newContext();
    // Use an independent admin login: logging out must revoke copied cookies too.
    const rootGuest=await (await rootContext.request.get(url+'/api/session')).json();
    assert.equal((await rootContext.request.post(url+'/api/login',{
      headers:{'X-CSRF-Token':rootGuest.csrf},data:{username:'thanhkthp2',password:'ui-acceptance-only-123'}
    })).status(),200);
    const session=await (await rootContext.request.get(url+'/api/session')).json();
    await logout();
    await authenticate(username,password+'-reset');
    assert(await page.locator('#users-nav').isHidden());
    assert.equal(await page.locator('[data-action="import"]').count(),0,'Teachers cannot import Excel');
    const data=await (await page.request.get(url+'/api/schedule')).json();
    const source=data.schedule.lessons.find(item=>item.class==='1B1'&&item.day===2&&item.period===1);
    const target=data.schedule.lessons.find(item=>item.class==='1B1'&&item.day===2&&item.period===2);
    await page.locator(`[data-action="select-lesson"][data-id="${source.id}"]`).click();
    await page.locator(`[data-action="select-lesson"][data-id="${target.id}"]`).click();
    await action('new-proposal').click();
    await page.waitForFunction(()=>document.querySelector('#send-proposal')?.disabled===false);
    await page.fill('#proposal-reason','Giáo viên gửi đề xuất điều chỉnh lịch kiểm thử.');
    await page.locator('#send-proposal').click();
    await page.locator('#modal').waitFor({state:'hidden'});
    await action('review').waitFor();
    await action('review').click();
    assert.equal(await page.locator('[data-action="approve"], [data-action="reject"], #review-note').count(),0,'Teachers only view proposal details');
    await action('close').click();
    const proposal=(await (await page.request.get(url+'/api/proposals')).json()).proposals[0];
    const teacherSession=await (await page.request.get(url+'/api/session')).json();
    assert.equal((await page.request.post(url+`/api/proposals/${proposal.id}/review`,{
      headers:{'X-CSRF-Token':teacherSession.csrf},data:{action:'approve',note:''}
    })).status(),403);
    assert.equal((await page.request.post(url+'/api/import',{
      headers:{'X-CSRF-Token':teacherSession.csrf}
    })).status(),403);
    await page.goto(url+'/#users');await page.locator('.excel-timetable').waitFor();
    assert(page.url().endsWith('#schedule'));
    assert.equal((await page.request.get(url+'/api/users')).status(),403);
    // Upgrading the teacher also ends the previous session; the new login has manager controls.
    assert.equal((await rootContext.request.patch(url+`/api/users/${user.id}`, {
      headers:{'X-CSRF-Token':session.csrf},data:{username,name:'Tên đã chỉnh sửa',active:true,role:'manager'}
    })).status(),200);
    await page.reload();await page.locator('#guest-header').waitFor();
    await authenticate(username,password+'-reset');
    assert.equal(await page.locator('[data-action="import"]').count(),1);
    await page.locator('[data-page="proposals"]').click();
    await action('review').click();
    assert.equal(await page.locator('[data-action="approve"], [data-action="reject"]').count(),2);
    await page.fill('#review-note','Quản lý từ chối đề xuất trong kiểm thử.');
    await action('reject').click();
    await page.locator('#modal').waitFor({state:'hidden'});
    // Simulate the root locking a different account while that account is browsing.
    assert.equal((await rootContext.request.patch(url+`/api/users/${user.id}`, {
      headers:{'X-CSRF-Token':session.csrf},data:{username,name:'Tên đã chỉnh sửa',active:false}
    })).status(),200);
    await page.reload();await page.locator('#guest-header').waitFor();
    await page.locator('.excel-timetable').waitFor();
    assert(await page.locator('.sidebar').isHidden());
    assert.equal(await page.locator('.draft-toolbar').count(),0);
    assert.equal((await page.request.get(url+'/api/versions')).status(),401);
    await rootContext.close();
    assert.deepEqual(errors,[]);
    console.log('PASS: guest desktop/mobile, role selection on create/edit, teacher preview/submission, blocked teacher import/review, manager review, role changes and locked session removal.');
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
