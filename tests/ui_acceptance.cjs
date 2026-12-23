// Run against tests/prepare_ui.py, never the school's workspace.
const {chromium} = require(process.env.TKB_PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');

(async () => {
  const browser=await chromium.launch({headless:true,channel:process.env.TKB_BROWSER_CHANNEL || 'msedge'});
  const page=await browser.newPage({viewport:{width:1440,height:1000},reducedMotion:'reduce'});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error'&&!message.text().includes('503')) errors.push(message.text());});
  const url=process.env.TKB_TEST_URL || 'http://127.0.0.1:8090';
  assert(['127.0.0.1','localhost'].includes(new URL(url).hostname),'UI tests only run on a local test server');
  const artifacts=path.join(__dirname,'artifacts');
  await fs.mkdir(artifacts,{recursive:true});
  const clickAction=action=>page.locator(`[data-action="${action}"]`).first().click();
  const slot=id=>page.locator('.sheet-lesson').filter({has:page.locator('span')}).and(page.locator(`[data-id="${id}"]`));
  const getData=async()=> (await page.request.get(url+'/api/schedule')).json();
  const changedCount=()=>page.locator('.sheet-lesson.is-changed').count();
  const assertNoOverflow=async()=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Page overflows horizontally');
  const assertFullTableHeight=async()=>assert(await page.locator('.table-scroll').evaluate(el=>el.scrollHeight<=el.clientHeight+1&&el.querySelector('tbody:last-of-type tr:last-child').getBoundingClientRect().bottom<=el.getBoundingClientRect().bottom+1),'The table shows every row without an internal vertical scrollbar');
  const assertHeaderAligned=async()=>assert(await page.evaluate(()=>{
    const cells=[...document.querySelectorAll('.timetable-sticky-cell')];
    const headers=[...document.querySelectorAll('.excel-timetable thead th')];
    return cells.length===headers.length&&cells.every((cell,i)=>{
      const actual=cell.getBoundingClientRect(),expected=headers[i].getBoundingClientRect();
      return cell.textContent===headers[i].textContent&&Math.abs(actual.left-expected.left)<1&&Math.abs(actual.width-expected.width)<1;
    });
  }),'Pinned header text and columns match the timetable');
  const pinHeader=async()=>{
    await page.evaluate(()=>scrollTo(0,document.querySelector('.excel-timetable thead').getBoundingClientRect().top+scrollY+100));
    await page.waitForFunction(()=>{
      const header=document.querySelector('.timetable-sticky-header');
      return header&&!header.hidden&&Math.abs(header.getBoundingClientRect().top)<1;
    });
    await assertHeaderAligned();await assertFullTableHeight();
  };
  try {
    await page.goto(url);
    await page.locator('.excel-timetable').waitFor();
    assert(await page.locator('.sidebar').isHidden(),'Guests cannot see the side-menu');
    assert.equal(await page.locator('.draft-toolbar').count(),0,'Guests have read-only timetable controls');
    assert.equal(await page.locator('.sheet-lesson[draggable="true"]').count(),0);
    await page.locator('#guest-header [data-action="login"]').click();
    await page.fill('#username','thanhkthp2');await page.fill('#password','ui-acceptance-only-123');
    await page.locator('#login-form [type="submit"]').click();
    await page.locator('#modal').waitFor({state:'hidden'});
    await page.locator('.draft-toolbar').waitFor();
    // The compact rail leaves the top of the page to the timetable.
    const toggle=page.locator('#sidebar-toggle');
    assert.equal(await toggle.getAttribute('aria-expanded'),'false');
    const railWidth=await page.locator('.sidebar').evaluate(el=>el.getBoundingClientRect().width);
    const compactWidth=await page.locator('.schedule-panel').evaluate(el=>el.getBoundingClientRect().width);
    assert(railWidth<=64,'Sidebar starts as a compact rail');
    assert(await page.locator('.table-scroll').evaluate(el=>el.getBoundingClientRect().top<220),'Table starts near the top');
    await assertFullTableHeight();
    await page.locator('.table-scroll').hover();
    await page.mouse.wheel(0,450);
    await page.waitForFunction(()=>scrollY>0);
    assert.equal(await page.locator('.table-scroll').evaluate(el=>el.scrollTop),0,'Mouse wheel scrolls the page, not inside the timetable');
    await pinHeader();
    await page.screenshot({path:path.join(artifacts,'sticky-header-desktop.png')});
    // Enough content below the table lets us verify its lower sticky boundary.
    await page.evaluate(()=>{
      const spacer=document.createElement('div');spacer.id='sticky-test-spacer';spacer.style.height='1200px';document.body.append(spacer);
      scrollTo(0,document.querySelector('.excel-timetable').getBoundingClientRect().bottom+scrollY-30);
    });
    await page.waitForFunction(()=>{
      const header=document.querySelector('.timetable-sticky-header');
      return !header.hidden&&header.getBoundingClientRect().top<0&&header.getBoundingClientRect().bottom<=31;
    });
    await page.evaluate(()=>scrollBy(0,60));
    await page.waitForFunction(()=>document.querySelector('.timetable-sticky-header').hidden);
    await page.evaluate(()=>document.querySelector('#sticky-test-spacer').remove());
    await page.evaluate(()=>scrollTo(0,0));
    await page.waitForFunction(()=>document.querySelector('.timetable-sticky-header').hidden);
    const exported=page.locator('#footer-actions a');
    assert.equal(await exported.getAttribute('href'),'/api/export');
    assert.equal(await page.locator('#page-content a[href="/api/export"]').count(),0,'Export lives in the page footer');
    assert(await exported.evaluate(el=>el.getBoundingClientRect().top>document.querySelector('.schedule-panel').getBoundingClientRect().bottom));
    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-expanded'),'true');
    assert(await page.locator('#workspace-context').isVisible());
    assert(await page.locator('.schedule-panel').evaluate((el,width)=>el.getBoundingClientRect().width<width-150,compactWidth));
    await pinHeader();
    await page.evaluate(()=>scrollTo(0,0));
    await page.screenshot({path:path.join(artifacts,'sidebar-expanded-desktop.png'),fullPage:true});
    await page.reload();await page.locator('.excel-timetable').waitFor();
    assert.equal(await toggle.getAttribute('aria-expanded'),'true','Expanded sidebar survives reload');
    await page.keyboard.press('Escape');
    assert.equal(await toggle.getAttribute('aria-expanded'),'false');
    assert(await page.locator('#workspace-context').isHidden());
    await page.reload();await page.locator('.excel-timetable').waitFor();
    assert.equal(await toggle.getAttribute('aria-expanded'),'false','Compact sidebar survives reload');
    const initial=await getData();
    const baseline=await (await page.request.get(url+'/api/export')).body();
    const source=initial.schedule.lessons.find(x=>x.class==='1B1'&&x.day===2&&x.period===1);
    const target=initial.schedule.lessons.find(x=>x.class==='1B1'&&x.day===2&&x.period===2);
    const wrong=initial.schedule.lessons.find(x=>x.class==='1B2'&&x.day===2&&x.period===2);
    assert.notEqual(source.subject,target.subject,'Use distinct source and target lessons');
    assert.deepEqual(await page.locator('thead th').allTextContents(),[
      'Thứ','Buổi','Tiết',...Object.values(initial.schedule.classes).filter(x=>x.grade===1).flatMap(x=>[x.name+x.gvc,'GV CB']),
    ]);
    await assertNoOverflow();
    await page.screenshot({path:path.join(artifacts,'minimal-desktop.png'),fullPage:true});

    // Native drag, undo, and cross-class protection.
    await slot(source.id).dragTo(slot(target.id));
    assert.equal((await slot(source.id).innerText()).replace('*','').trim(),target.subject);
    assert.equal(await changedCount(),2);
    assert.deepEqual(await (await page.request.get(url+'/api/export')).body(),baseline);
    await clickAction('undo-draft');
    assert.equal(await changedCount(),0);
    // Ctrl+Z shares the button's undo stack and saves the result after reload.
    await slot(source.id).click();await slot(target.id).click();
    await slot(source.id).click();await slot(target.id).click();
    assert.equal(await changedCount(),0,'Two swaps can cancel out while retaining undo history');
    await page.keyboard.press('Control+z');
    assert.equal(await changedCount(),2,'Ctrl+Z undoes one swap at a time');
    await page.locator('#class-filter').focus();await page.keyboard.press('Control+z');
    assert.equal(await changedCount(),2,'Select controls keep their native keyboard behavior');
    await slot(source.id).focus();
    await page.keyboard.press('Control+Shift+z');
    assert.equal(await changedCount(),2,'Redo shortcut must not undo');
    await page.keyboard.press('Control+z');
    assert.equal(await changedCount(),0,'Ctrl+Z undoes the last swap');
    await page.keyboard.press('Control+z');
    assert.equal(await changedCount(),0,'Ctrl+Z is safe with an empty undo stack');
    await page.reload();await page.locator('.excel-timetable').waitFor();
    assert.equal(await changedCount(),0,'Keyboard undo is persisted');
    await slot(source.id).click();await slot(wrong.id).click();
    assert.equal(await changedCount(),0);
    await clickAction('cancel-selection');

    // Keyboard alternative; selection can be cancelled with Escape.
    await slot(source.id).focus();await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('.is-selected').count(),0);
    await slot(source.id).focus();await page.keyboard.press('Enter');
    await slot(target.id).focus();await page.keyboard.press('Space');
    assert.equal(await changedCount(),2);
    await page.reload();await page.locator('.excel-timetable').waitFor();
    assert.equal(await changedCount(),2,'Draft survives reload');
    await page.locator('[data-action="sheet-grade"][data-grade="2"]').click();
    await page.locator('[data-action="sheet-grade"][data-grade="1"]').click();
    assert.equal(await changedCount(),2,'Draft survives sheet changes');
    await page.selectOption('#class-filter','1B1');
    await assertFullTableHeight();
    await page.setViewportSize({width:1440,height:600});
    await pinHeader();
    assert.deepEqual(await page.locator('.timetable-sticky-cell').allTextContents(),['Buổi','Tiết','Thứ Hai','Thứ Ba','Thứ Tư','Thứ Năm','Thứ Sáu']);
    await page.screenshot({path:path.join(artifacts,'sticky-header-single-class.png')});
    await page.evaluate(()=>scrollTo(0,0));
    await page.setViewportSize({width:1440,height:1000});
    // One class uses weekdays across, with morning and afternoon row groups.
    assert.deepEqual(await page.locator('thead th').allTextContents(),['Buổi','Tiết','Thứ Hai','Thứ Ba','Thứ Tư','Thứ Năm','Thứ Sáu']);
    assert.equal(await page.locator('.single-class-timetable tbody tr').count(),7);
    assert.deepEqual(await page.locator('tbody .session-col').allTextContents(),['Sáng','Chiều']);
    assert.deepEqual(await page.locator('tbody .period-col').allTextContents(),['1','2','3','4','1','2','3']);
    const singleGrid=await page.locator('.single-class-timetable tbody tr').evaluateAll(rows=>rows.map(row=>[...row.querySelectorAll('td')].map(cell=>cell.querySelector('.sheet-lesson')?.dataset.id||null)));
    assert.deepEqual(singleGrid,[1,2,3,4,5,6,7].map(period=>[2,3,4,5,6].map(day=>initial.schedule.lessons.find(x=>x.class==='1B1'&&x.day===day&&x.period===period)?.id||null)),'Every lesson and empty slot stays at its original day and period');
    const specialist=initial.schedule.lessons.find(x=>x.class==='1B1'&&x.specialist);
    if(specialist) {
      const currentSlot=specialist.id===source.id?target.id:specialist.id===target.id?source.id:specialist.id;
      assert.equal(await slot(currentSlot).locator('.lesson-teacher').innerText(),specialist.teacher);
    }
    const across=initial.schedule.lessons.find(x=>x.class==='1B1'&&x.day!==source.day&&x.period>4&&x.subject!==target.subject);
    assert(across,'A distinct lesson in another day and session is available');
    await slot(source.id).dragTo(slot(across.id));
    assert.equal(await slot(source.id).locator('span').first().innerText(),across.subject,'Drag works across days and sessions');
    await page.keyboard.press('Control+z');
    assert.equal(await slot(source.id).locator('span').first().innerText(),target.subject,'Ctrl+Z restores the prior draft in the weekly view');
    await slot(source.id).click();await slot(across.id).click();
    assert.equal(await slot(source.id).locator('span').first().innerText(),across.subject,'Tap selection works in the weekly view');
    await page.keyboard.press('Control+z');
    assert.equal(await changedCount(),2,'Weekly view changes share the existing undo stack');
    await assertNoOverflow();
    await page.screenshot({path:path.join(artifacts,'single-class-desktop.png'),fullPage:true});
    await page.selectOption('#class-filter','');
    assert.equal(await page.locator('.single-class-timetable').count(),0,'All classes return to the original Excel layout');
    assert.equal(await changedCount(),2,'Changing layout preserves the draft');

    // All specialist columns and deep-link back to a class.
    await clickAction('sheet-specialists');
    await assertFullTableHeight();
    await pinHeader();
    await page.evaluate(()=>scrollTo(0,0));
    assert.equal(await page.locator('thead th').count(),new Set(initial.schedule.specialists.map(x=>x.teacher)).size+3);
    await page.locator('.sheet-lesson').first().click();
    assert.equal(await page.locator('.is-selected').count(),1);
    await clickAction('cancel-selection');
    await page.locator('[data-action="sheet-grade"][data-grade="1"]').click();

    // Failed preview keeps the draft and allows retry before sending.
    await page.route('**/api/preview',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Kiểm tra tạm gián đoạn.'})}),{times:1});
    await clickAction('new-proposal');
    await page.locator('#form-error:not(.hidden)').waitFor();
    assert(await page.locator('#send-proposal').isDisabled());
    await clickAction('preview');
    await page.waitForFunction(()=>!document.querySelector('#send-proposal').disabled);
    await page.fill('#proposal-author','Người kiểm thử giao diện');
    await page.fill('#proposal-reason','Kiểm tra kéo thả và gửi bản nháp sau khi xem lại.');
    await page.keyboard.press('Control+z');
    assert.equal(await changedCount(),2,'Text editing in the dialog must not undo timetable changes');
    await page.fill('#proposal-reason','Kiểm tra kéo thả và gửi bản nháp sau khi xem lại.');
    await page.screenshot({path:path.join(artifacts,'proposal-review.png'),fullPage:true});
    await clickAction('close');
    assert.equal(await changedCount(),2,'Closing review retains draft');
    await clickAction('new-proposal');
    await page.waitForFunction(()=>!document.querySelector('#send-proposal').disabled);
    assert.equal(await page.inputValue('#proposal-author'),'Người kiểm thử giao diện');
    assert.equal(await page.inputValue('#proposal-reason'),'Kiểm tra kéo thả và gửi bản nháp sau khi xem lại.');
    await page.fill('#proposal-author','Người kiểm thử giao diện');
    await page.fill('#proposal-reason','Kiểm tra gửi đề xuất từ bản nháp đã xem lại.');
    await page.locator('#send-proposal').click();
    await page.waitForURL('**/#proposals');await page.locator('.proposal').first().waitFor();
    assert.equal((await getData()).version,initial.version,'Submitting does not publish');
    await page.locator('a[data-page="schedule"]').click();
    assert.equal(await changedCount(),0,'Submitted draft cleared');

    // Phone: no page overflow; table scrolls independently, tap-to-swap works.
    await page.setViewportSize({width:375,height:812});await assertNoOverflow();
    const mobileWidth=await page.locator('.schedule-panel').evaluate(el=>el.getBoundingClientRect().width);
    await toggle.click();
    assert(await page.locator('#sidebar-backdrop').isVisible());
    await assertNoOverflow();
    assert.equal(await page.locator('.schedule-panel').evaluate(el=>el.getBoundingClientRect().width),mobileWidth,'Mobile sidebar overlays the table');
    await page.screenshot({path:path.join(artifacts,'sidebar-expanded-mobile.png'),fullPage:true});
    await page.locator('#sidebar-backdrop').click({position:{x:360,y:200}});
    assert.equal(await toggle.getAttribute('aria-expanded'),'false');
    await toggle.click();
    await page.locator('a[data-page="versions"]').click();
    await page.locator('.history-row').first().waitFor();
    assert.equal(await page.locator('.timetable-sticky-header').count(),0,'Leaving the timetable removes its pinned header');
    assert.equal(await toggle.getAttribute('aria-expanded'),'false','Mobile navigation closes the sidebar');
    await page.locator('a[data-page="schedule"]').click();
    await page.locator('.excel-timetable').waitFor();
    await slot(source.id).click();await slot(target.id).click();
    assert.equal(await changedCount(),2);
    await page.selectOption('#class-filter','1B1');
    await assertNoOverflow();
    await assertFullTableHeight();
    assert(await page.locator('.table-scroll').evaluate(el=>el.scrollWidth>el.clientWidth),'The weekly view scrolls inside the table on a phone');
    await page.setViewportSize({width:375,height:520});
    await pinHeader();
    await page.locator('.table-scroll').evaluate(el=>{el.scrollLeft=200;});
    await page.waitForFunction(()=>document.querySelector('.timetable-sticky-header').scrollLeft===document.querySelector('.table-scroll').scrollLeft);
    await assertHeaderAligned();
    await page.locator('.timetable-sticky-header').evaluate(el=>{el.scrollLeft=320;});
    await page.waitForFunction(()=>document.querySelector('.table-scroll').scrollLeft===320);
    await assertHeaderAligned();
    await page.screenshot({path:path.join(artifacts,'sticky-header-mobile.png')});
    await page.evaluate(()=>scrollTo(0,0));
    await page.setViewportSize({width:375,height:812});
    await page.screenshot({path:path.join(artifacts,'single-class-mobile.png'),fullPage:true});
    await page.selectOption('#class-filter','');
    await page.evaluate(()=>scrollTo(0,0));
    await page.locator('#toast').waitFor({state:'hidden'});
    await page.screenshot({path:path.join(artifacts,'minimal-mobile.png'),fullPage:true});
    await page.setViewportSize({width:812,height:375});await assertNoOverflow();
    await assertFullTableHeight();
    for(const [width,height] of [[768,1024],[1024,768],[1440,1000]]) {
      await page.setViewportSize({width,height});await assertNoOverflow();
      await assertFullTableHeight();
    }

    // Changing official version invalidates a draft, including after reload.
    const session=await (await page.request.get(url+'/api/session')).json();
    await clickAction('new-proposal');
    await page.waitForFunction(()=>!document.querySelector('#send-proposal').disabled);
    const response=await page.request.post(url+'/api/import',{
      headers:{'X-CSRF-Token':session.csrf},multipart:{version:String(initial.version),file:{name:'KIEM_THU_NHAP_LAI.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:baseline}},
    });
    assert.equal(response.status(),201);
    await page.waitForFunction(()=>document.querySelector('#send-proposal').disabled,null,{timeout:22000});
    await clickAction('close');
    await page.locator('.stale-draft').waitFor();
    await page.locator('.table-scroll').focus();await page.keyboard.press('Control+z');
    assert.equal(await page.locator('.stale-draft').count(),1,'Keyboard undo cannot change an expired draft');
    await page.reload();await page.locator('.stale-draft').waitFor();
    assert(await page.locator('[data-action="new-proposal"]').isDisabled());
    assert.equal(await changedCount(),0,'Stale content is never overlaid on the new official timetable');
    await clickAction('reset-draft');
    assert.equal(await page.locator('.stale-draft').count(),0);
    await slot(source.id).click();await slot(target.id).click();
    assert.equal(await changedCount(),2,'New draft can be created on current version');
    await clickAction('reset-draft');
    assert.deepEqual(errors,[],'No browser, JavaScript, or CSP errors');
    console.log('PASS: Pinned timetable headers, column alignment, two-way horizontal sync, lower boundary, resize and navigation cleanup, single-class weekly layout and lesson mapping, cross-day/session drag and undo, mobile table scrolling, collapsible sidebar, persisted layout, footer export, mobile overlay, Excel layout, drag/drop, undo, Ctrl+Z with text-entry and stale-draft guards, class protection, keyboard, reload, filters, specialist view, preview retry, submission, mobile, breakpoints, stale-version protection.');
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
