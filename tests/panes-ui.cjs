// Optional browser regression check: run against npm run dev, using synthetic IPC only.
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 const page=await browser.newPage({viewport:{width:1440,height:960}});page.setDefaultTimeout(10000);
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 try{
 await page.goto('http://127.0.0.1:1420/tests/explorer.html');
 const left=page.getByRole('region',{name:'Left explorer'}),right=page.getByRole('region',{name:'Right explorer'});
 assert.equal(await left.locator('select').first().inputValue(),'local');
 await page.locator('.app-header').getByRole('button',{name:'Connect storage',exact:true}).click();
 await page.getByRole('tab',{name:'Connection JSON',exact:true}).click();
 await page.locator('textarea').fill(JSON.stringify({name:'QA storage',provider:'AWS S3',endpoint:'https://s3.us-east-1.amazonaws.com',region:'us-east-1',accessKey:'test-key',secretKey:'test-secret',pathStyle:true,allowInsecure:false}));
 await page.getByRole('button',{name:'Connect to storage',exact:true}).click();
 await right.getByRole('checkbox',{name:'Select Documents',exact:true}).waitFor();
 await left.getByRole('button',{name:'Left choose local folder',exact:true}).click();
 await left.getByRole('checkbox',{name:'Select Campaign assets',exact:true}).waitFor();
 async function last(cmd){return page.evaluate(cmd=>window.__calls.filter(c=>c.cmd===cmd).at(-1)?.args,cmd)}
 async function execute(from,name,cmd,check){
  await from.getByRole('checkbox',{name:'Select '+name,exact:true}).check();
  await from.getByRole('button',{name:'Copy selected',exact:true}).click();
  await page.getByRole('button',{name:'Start copy',exact:true}).waitFor();
  check(await last(cmd));
  await page.getByRole('button',{name:'Start copy',exact:true}).click();
  await page.getByText('1 items copied · 0 skipped',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Dismiss copy result'}).click();
 }
 await execute(left,'Campaign assets','prepare_local_upload',a=>{assert.equal(a.rootId,'local-qa-1');assert.equal(a.bucket,'explorer-qa')});
 console.log('PASS local → bucket');
 await left.getByLabel('Left location',{exact:true}).selectOption(JSON.stringify(['qa','archive-qa']));
 await right.getByRole('button',{name:'Right choose local folder'}).click();
 await execute(left,'Documents','prepare_remote_download',a=>{assert.equal(a.rootId,'local-qa-2');assert.equal(a.bucket,'archive-qa')});
 await execute(right,'Launch checklist.md','prepare_local_upload',a=>{assert.equal(a.rootId,'local-qa-2');assert.equal(a.bucket,'archive-qa')});
 console.log('PASS bucket left ↔ local right');
 await left.getByLabel('Left location',{exact:true}).selectOption('local');
 assert.equal(await page.evaluate(()=>window.__calls.filter(c=>c.cmd==='choose_local_folder').length),2,'returning to local preserves the chosen root');
 await execute(left,'Campaign assets','prepare_local_copy',a=>{assert.equal(a.source.rootId,'local-qa-1');assert.equal(a.destination.rootId,'local-qa-2')});
 await execute(right,'Product footage','prepare_local_copy',a=>{assert.equal(a.source.rootId,'local-qa-2');assert.equal(a.destination.rootId,'local-qa-1')});
 console.log('PASS local ↔ local');
 await left.getByLabel('Left location',{exact:true}).selectOption(JSON.stringify(['qa','archive-qa']));
 await right.getByLabel('Right location',{exact:true}).selectOption(JSON.stringify(['qa','explorer-qa']));
 await execute(left,'Documents','prepare_remote_copy',a=>{assert.equal(a.source.bucket,'archive-qa');assert.equal(a.destination.bucket,'explorer-qa')});
 await execute(right,'Images','prepare_remote_copy',a=>{assert.equal(a.source.bucket,'explorer-qa');assert.equal(a.destination.bucket,'archive-qa')});
 console.log('PASS bucket ↔ bucket');
 await page.evaluate(()=>window.__paginate=true);await right.getByRole('button',{name:'Right refresh',exact:true}).click();await right.getByRole('button',{name:'Load more',exact:true}).click();await right.getByRole('checkbox',{name:'Select Brand guidelines.pdf',exact:true}).waitFor();assert.equal(await right.getByRole('checkbox',{name:'Select Documents',exact:true}).count(),1,'load more deduplicates overlapping objects');await page.evaluate(()=>window.__paginate=false);

 await right.getByRole('group',{name:'Gameplay',exact:true}).dragTo(left.getByRole('group',{name:'Documents',exact:true}));
 await page.getByRole('button',{name:'Start copy'}).waitFor();assert.equal((await last('prepare_remote_copy')).destination.prefix,'Documents/');
 await page.getByRole('button',{name:'Cancel',exact:true}).click();
 await left.getByRole('button',{name:'Open folder Gameplay',exact:true}).click();
 await left.getByRole('checkbox',{name:'Select Nested clip.mp4',exact:true}).waitFor();
 assert.equal(await right.getByRole('checkbox',{name:'Select Documents',exact:true}).count(),1);
 await left.getByRole('button',{name:'Left back'}).click();await left.getByRole('checkbox',{name:'Select Documents',exact:true}).waitFor();
 await left.getByRole('button',{name:'Left forward'}).click();await left.getByRole('checkbox',{name:'Select Nested clip.mp4',exact:true}).waitFor();
 await left.getByRole('button',{name:'Left up',exact:true}).click();
 await left.getByRole('button',{name:'Left list view'}).click();await right.getByRole('button',{name:'Right list view'}).click();
 for(const cls of ['.explorer-pane-heading','.explorer-pane-location','.explorer-pane-navigation','.explorer-pane-search','.explorer-pane-actions','.explorer-columns','.explorer-pane-copy']){const a=await left.locator(cls).boundingBox(),b=await right.locator(cls).boundingBox();assert.equal(a.y,b.y,cls+' aligned');assert.equal(a.height,b.height,cls+' same height')}
 await left.getByLabel('Left search',{exact:true}).fill('no-such-file');await left.getByText('No matching files.',{exact:true}).waitFor();await left.getByLabel('Left search',{exact:true}).fill('');
 await left.getByRole('group',{name:'Free Bet Blackjack - Gameplay: Free Double.mp4',exact:true}).click();
 await page.locator('.pane-inspector video').waitFor();assert.equal(await page.locator('.pane-inspector video').evaluate(v=>v.autoplay),true);await page.getByRole('button',{name:'Close file inspector'}).click();
 await right.getByRole('group',{name:'Brand guidelines.pdf',exact:true}).click();await page.locator('.pane-inspector canvas').first().waitFor();await page.getByRole('tab',{name:'Details',exact:true}).click();await page.locator('.pane-metadata').waitFor();await page.getByRole('tab',{name:'Versions',exact:true}).click();await page.getByText('No versions returned by this provider.').waitFor();await page.getByRole('button',{name:'Close file inspector'}).click();
 console.log('PASS independent navigation, matching rows, search, streaming preview and PDF/details/versions');
 await right.getByRole('checkbox',{name:'Select Brand guidelines.pdf',exact:true}).uncheck();
 await right.getByRole('checkbox',{name:'Select Documents',exact:true}).check();await right.getByRole('button',{name:'Right delete selected'}).click();await page.getByRole('heading',{name:'Delete “Documents”?',exact:true}).waitFor();await page.getByRole('button',{name:'Cancel',exact:true}).click();
 await right.getByRole('button',{name:'Right new folder'}).click();await page.getByLabel('Folder name',{exact:true}).fill('New folder');await page.getByRole('button',{name:'Create folder',exact:true}).click();await page.getByText('Folder created',{exact:true}).waitFor();assert.equal((await last('create_folder')).bucket,'explorer-qa');
 await left.getByLabel('Left location',{exact:true}).selectOption('local');await left.getByRole('button',{name:'Left new folder'}).click();await page.getByLabel('Folder name',{exact:true}).fill('New local folder');await page.getByRole('button',{name:'Create folder',exact:true}).click();await page.waitForFunction(()=>window.__calls.some(c=>c.cmd==='create_local_folder'));assert.equal((await last('create_local_folder')).rootId,'local-qa-1');
 await left.getByRole('button',{name:'Left grid view'}).click();await right.getByRole('button',{name:'Right grid view'}).click();
 for(const theme of ['light','dark']){await page.getByLabel('Appearance',{exact:true}).selectOption(theme);for(const width of [1440,1000]){await page.setViewportSize({width,height:900});await page.waitForTimeout(250);assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no horizontal overflow');await page.screenshot({path:join(tmpdir(), `dock-080-${theme}-${width}.png`)})}}
 await page.getByRole('button',{name:'Settings and shortcuts'}).click();await page.getByRole('button',{name:'Export workspace',exact:true}).click();assert.equal(await page.getByRole('checkbox',{name:'Include connection credentials'}).isChecked(),false);await page.getByRole('button',{name:'Save .3am file'}).click();await page.waitForFunction(()=>window.__lastExport);assert.equal((await page.evaluate(()=>window.__lastExport)).connections[0].buckets.length,2);
 assert.deepEqual(errors,[]);console.log('PASS all pane flows, local/remote folder actions, dark/light 1000–1440, workspace export; no browser errors.');
 }catch(e){await page.screenshot({path:join(tmpdir(), 'dock-080-failure.png')});throw e}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
