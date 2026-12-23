// Optional UI regression test: local HTTP server, mocked API, no production requests.
// Requires Playwright and a Chromium executable (CHROMIUM_PATH can override).
const {chromium,devices}=require('playwright');
const assert=require('node:assert/strict');
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const server=http.createServer((req,res)=>{
 const file=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname.replace(/\/$/,'/index.html'));
 if(!file.startsWith(root+path.sep)||!fs.existsSync(file)){res.writeHead(404).end();return;}
 const ext=path.extname(file);res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/json','.svg':'image/svg+xml','.png':'image/png'})[ext]||'application/octet-stream');fs.createReadStream(file).pipe(res);
});
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aH1sAAAAASUVORK5CYII=','base64');
async function scenario(browser,mobile){
 const context=await browser.newContext(mobile?{...devices['iPhone 13'],acceptDownloads:true,serviceWorkers:'block'}:{viewport:{width:1440,height:900},acceptDownloads:true,serviceWorkers:'block'});
 const page=await context.newPage(),errors=[];
 page.on('pageerror',err=>errors.push(err.message));
 const until=Date.now()+86400000,sessionExpiresAt=Date.now()+28800000;
 const prefs={openingPage:'files'};const drafts=[{slot:1,title:'Sample code',code:'REPORT test.',updatedAt:Date.now(),revision:'a'.repeat(40)},...Array.from({length:4},(_,i)=>({slot:i+2,title:'',code:'',updatedAt:null,revision:'empty'}))];for(let i=1;i<=5;i++){prefs['code'+i]='';prefs['screenshots'+i]='';}
 let files=[{slot:1,id:'one',name:'Z_ASSEMBLY.xml',bytes:3,expiresAt:until},{slot:2,id:'two',name:'Test_Cases.xlsx',bytes:3,expiresAt:until}];
 const bodies=new Map([['one',Buffer.from('xml')],['two',Buffer.from('xls')]]),puts=[],removed=[],imageGets=[],imageDeletes=[];
 const codeGets=[],galleryGets=[];let holdReads=false,releaseReads;let readGate;let signedIn=false,privateRequests=0;
 const images=new Map([1,2,3].map(i=>[i,{index:i,token:String(i).repeat(40),revision:String(i).repeat(64),expiresAt:until,storedBytes:png.length,name:'image-'+i+'.png',bytes:png.length,thumbnail:'data:image/png;base64,'+png.toString('base64')}]));
 await context.route('**/api/**',async route=>{
  const req=route.request(),u=new URL(req.url()),kind=u.searchParams.get('kind'),slot=Number(u.searchParams.get('slot')),index=u.searchParams.get('index'),method=req.method();
  const send=(json,status=200)=>route.fulfill({status,json});
  if(u.pathname==='/api/auth'){
   if(method==='POST'&&req.postDataJSON().action==='logout'){signedIn=false;return send({success:true});}
   if(method==='POST'&&req.postDataJSON().password==='synthetic-browser-password')signedIn=true;
   return signedIn?send({success:true,workspaceId:'owner',sessionExpiresAt,geminiConfigured:true}):send({error:'Unauthorized'},401);
  }
  if(!signedIn){privateRequests++;return send({error:'Unauthorized'},401);}
  if(u.pathname==='/api/health')return send({server:'ready'});
  if(kind==='preferences')return send({preferences:prefs});
  if(kind==='code-list')return send({slots:drafts.map(d=>({slot:d.slot,title:d.title,updatedAt:d.updatedAt,occupied:d.revision!=='empty'}))});
  if(kind==='file'){
   if(u.searchParams.get('slot')==='list')return send({files,maxFiles:5,maxFileBytes:3000000,sessionExpiresAt});
   if(method==='PUT'){const b=req.postDataJSON(),body=Buffer.from(b.data,'base64'),f={slot,id:b.uploadId,name:b.name,bytes:body.length,expiresAt:until};puts.push(slot);files.push(f);bodies.set(f.id,body);return send({file:f,sessionExpiresAt},201);}
   if(method==='DELETE'){removed.push(req.postDataJSON().id);files=files.filter(f=>f.id!==req.postDataJSON().id);return send({deleted:true,sessionExpiresAt});}
   const f=files.find(f=>f.slot===slot&&f.id===u.searchParams.get('id'));if(!f)return send({error:'missing'},404);return route.fulfill({status:200,contentType:'application/octet-stream',body:bodies.get(f.id)});
  }
  if(kind==='summary')return send({slots:Array.from({length:5},(_,i)=>({slot:i+1,entries:i===0?[...images.values()]:[]})),textCount:0,textBytes:0,redisRoundTripMs:1,checkedAt:Date.now(),sessionExpiresAt});
  if(kind==='image'){
   if(index==='list'){galleryGets.push(slot);if(holdReads)await readGate;return send({slot,entries:slot===1?[...images.values()]:[]});}
   const i=Number(index),item=images.get(i);
   if(method==='DELETE'){assert.equal(req.postDataJSON().revision,item.revision);imageDeletes.push(i);images.delete(i);return send({slot,index:i,revision:'empty',deleted:true});}
   imageGets.push(i);return send({slot,index:i,revision:item.revision,image:{name:item.name,data:item.thumbnail,syncToken:item.token,expiresAt:until}});
  }
  codeGets.push(slot);if(holdReads)await readGate;return send(drafts[slot-1]||{slot,title:'',code:'',revision:'empty'});
 });
 page.on('dialog',d=>d.accept());
 await page.goto('http://127.0.0.1:'+server.address().port+'/');
 await page.locator('#publicTitle').filter({hasText:"Hi, I'm Abaan."}).waitFor();
 assert.equal(await page.locator('#workspaceShell').isHidden(),true);
 assert.equal(await page.locator('.orbit-public-github').getAttribute('href'),'https://github.com/abaan0');
 assert.ok(await page.locator('.orbit-public-layout').evaluate(e=>e.scrollWidth<=e.clientWidth+1));
 const field=page.locator('#passwordInput');
 await field.fill('wrong-synthetic-password');
 await page.locator('#toggleAccessCode').click();
 assert.equal(await field.getAttribute('type'),'text');
 await page.locator('#toggleAccessCode').click();
 assert.equal(await field.getAttribute('type'),'password');
 await page.locator('#authForm button[type=submit]').click();
 await page.locator('#authError').filter({hasText:'Incorrect access code'}).waitFor();
 assert.equal(await field.inputValue(),'');
 assert.equal(await page.locator('#workspaceShell').isHidden(),true);
 assert.equal(privateRequests,0);
 if(process.env.ORBIT_SCREENSHOTS)await page.screenshot({path:process.env.ORBIT_SCREENSHOTS+'/landing-'+(mobile?'mobile':'desktop')+'.png'});
 await field.fill('synthetic-browser-password');
 await page.locator('#authForm button[type=submit]').click();
 await page.locator('#authOverlay').waitFor({state:'hidden'});
 await page.locator('#fvCount').filter({hasText:'2 of 5 files'}).waitFor();
 const fullWidth=await page.locator('.file-vault').evaluate(e=>e.scrollWidth<=e.clientWidth+1);assert.ok(fullWidth);
 const split=await page.locator('.fv-layout').evaluate(e=>getComputedStyle(e).gridTemplateColumns.split(' ').length);assert.equal(split,mobile?1:2);
 if(mobile)await page.locator('#fvInput').setInputFiles([{name:'label.pdf',mimeType:'application/pdf',buffer:Buffer.from('PDF')},{name:'driver.abap',mimeType:'text/plain',buffer:Buffer.from('ABAP')}]);
 else await page.locator('#orbitFileVault').evaluate(root=>{const data=new DataTransfer();data.items.add(new File(['PDF'],'label.pdf',{type:'application/pdf'}));data.items.add(new File(['ABAP'],'driver.abap',{type:'text/plain'}));root.dispatchEvent(new DragEvent('drop',{dataTransfer:data,bubbles:true,cancelable:true}));});
 await page.locator('#fvUpload').filter({hasText:'Upload 2 files'}).waitFor();assert.deepEqual(puts,[]);
 if(process.env.ORBIT_SCREENSHOTS)await page.screenshot({path:process.env.ORBIT_SCREENSHOTS+'/file-'+(mobile?'mobile':'desktop')+'.png'});
 await page.locator('#fvUpload').click();await page.locator('#fvCount').filter({hasText:'4 of 5 files'}).waitFor();assert.deepEqual(puts,[3,4]);
 if(mobile){
 await page.getByRole('checkbox',{name:'Select label.pdf',exact:true}).check();
 await page.getByRole('checkbox',{name:'Select driver.abap',exact:true}).check();
 await page.locator('#fvDownloadSelected').click();await page.locator('#fvBatch').waitFor({state:'visible'});
 const d=page.waitForEvent('download');await page.getByRole('link',{name:'Save label.pdf'}).click();assert.equal((await d).suggestedFilename(),'label.pdf');
 await page.getByRole('button',{name:'Close prepared files'}).click();
 await page.getByRole('checkbox',{name:'Select driver.abap',exact:true}).uncheck();
 }
 await page.getByRole('checkbox',{name:'Select label.pdf',exact:true}).check();
 const download=page.waitForEvent('download');await page.locator('#fvDownloadSelected').click();assert.equal((await download).suggestedFilename(),'label.pdf');
 await page.locator('#fvDeleteSelected').click();await page.locator('#fvCount').filter({hasText:'3 of 5 files'}).waitFor();assert.equal(removed.length,1);
 const nav=mobile?page.locator('#orbitMobileNav').getByRole('button',{name:'Screenshots',exact:true}):page.locator('.orbit-view-nav').getByRole('button',{name:'Screenshot Vault',exact:true});
 await nav.click();const frame=page.frameLocator('iframe[src="/screenshots.html"]');await frame.getByRole('checkbox',{name:'Select Screenshot 2',exact:true}).check();
 await frame.locator('#selectedImageCount').filter({hasText:'1 selected'}).waitFor();
 const imageDownload=page.waitForEvent('download');await frame.locator('#downloadSelectedImages').click();assert.equal((await imageDownload).suggestedFilename(),'image-2.png');assert.ok(imageGets.includes(2));assert.equal(imageGets.filter(i=>i===2).length,1);
 await frame.locator('#deleteSelectedImages').click();await frame.locator('#selectedImageCount').filter({hasText:'0 selected'}).waitFor();assert.deepEqual(imageDeletes,[2]);assert.equal(images.size,2);
 await frame.locator('#selectAllImages').check();await frame.locator('#selectedImageCount').filter({hasText:'2 selected'}).waitFor();
 await frame.locator('#galleryCompact').click();assert.equal(await frame.locator('#gallery').evaluate(e=>e.classList.contains('compact')),true);
 await frame.locator('.tile').first().getByRole('button',{name:'Open',exact:true}).click();
 await frame.locator('#viewerTitle').filter({hasText:'Screenshot 1'}).waitFor();
 await frame.locator('#viewerNext').click();await frame.locator('#viewerTitle').filter({hasText:'Screenshot 3'}).waitFor();
 await frame.locator('#viewerPrevious').click();await frame.locator('#viewerTitle').filter({hasText:'Screenshot 1'}).waitFor();
 await frame.locator('#closeViewer').click();
 await frame.locator('[data-slot="5"] .slot-count').filter({hasText:'0/10'}).waitFor();
 readGate=new Promise(r=>releaseReads=r);holdReads=true;
 try{const instant=await frame.locator('[data-slot="2"]').evaluate(b=>{b.click();const d=b.ownerDocument;return {active:b.getAttribute('aria-pressed'),disabled:b.disabled,tiles:d.querySelectorAll('#gallery .tile').length};});assert.deepEqual(instant,{active:'true',disabled:false,tiles:0});}finally{holdReads=false;releaseReads();}
 await frame.locator('#selectedImageCount').filter({hasText:'0 selected'}).waitFor();assert.equal(await frame.locator('#downloadSelectedImages').isDisabled(),true);
 const codeNav=mobile?page.locator('#orbitMobileNav').getByRole('button',{name:'Code',exact:true}):page.locator('.orbit-view-nav').getByRole('button',{name:'Code Vault',exact:true});
 await codeNav.click();const code=page.frameLocator('iframe[src="/vault.html"]');await code.locator('.slot-title').filter({hasText:'Sample code'}).waitFor();
 assert.equal(await code.locator('.vault-layout').evaluate(e=>getComputedStyle(e).gridTemplateColumns.split(' ').length),mobile?1:2);
 if(!mobile){const visible=await code.locator('#saveBtn').evaluate(e=>e.getBoundingClientRect().bottom<=innerHeight);assert.ok(visible,'Save action visible without scrolling');}
 if(process.env.ORBIT_SCREENSHOTS)await page.screenshot({path:process.env.ORBIT_SCREENSHOTS+'/code-'+(mobile?'mobile':'desktop')+'.png'});
 // Preload all slots while opening File Vault. Force network reads to wait,
// then verify the UI changes synchronously without disabling inputs.
 await code.locator('[data-slot="5"] .slot-title').filter({hasText:'Empty'}).waitFor();
 assert.ok([1,2,3,4,5].every(n=>codeGets.includes(n)));
 assert.ok([1,2,3,4,5].every(n=>galleryGets.includes(n)));
 await page.waitForTimeout(2100);
 readGate=new Promise(r=>releaseReads=r);holdReads=true;
 try{
  const immediate=await code.locator('[data-slot="3"]').evaluate(b=>{b.click();const doc=b.ownerDocument;return {heading:doc.getElementById('editorHeading').textContent,disabled:doc.getElementById('draftCode').disabled,value:doc.getElementById('draftCode').value};});
  assert.deepEqual(immediate,{heading:'Slot 3',disabled:false,value:''});
  await code.locator('#draftCode').fill('unsaved');
  // Remote answer arrives while typing: it cannot replace the local edit.
  drafts[2]={slot:3,title:'Remote update',code:'REMOTE',updatedAt:Date.now(),revision:'b'.repeat(40)};
 }finally{holdReads=false;releaseReads();}
 await code.locator('[data-slot="3"] .slot-title').filter({hasText:'Untitled draft'}).waitFor();
 assert.equal(await code.locator('#draftCode').inputValue(),'unsaved');
 assert.equal(await page.evaluate(()=>localStorage.getItem('orbit-last-code-slot-v210:owner')),'3');
 await code.locator('#draftCode').fill('unsaved');await code.locator('#editorState').filter({hasText:'Unsaved changes'}).waitFor();
 if(!mobile){
  await code.locator('#draftCode').press('g');await code.locator('#draftCode').press('2');assert.equal(await code.locator('#draftCode').inputValue(),'unsavedg2');
  await code.locator('#editorHeading').click();await page.keyboard.press('g');await page.keyboard.press('5');
 }else{await page.locator('#orbitMobileNav').getByRole('button',{name:'More'}).click();await page.locator('#orbitMobileMore').getByRole('button',{name:'Health & usage'}).click();}
 await frame.locator('#usageFiles').filter({hasText:'3/5'}).waitFor();
 assert.match(await frame.locator('#usageSession').textContent(),/h.*m/);
 assert.deepEqual(errors,[]);
 console.log((mobile?'Mobile 390px touch emulation':'Desktop 1440px')+': passed file queue, downloads, screenshot navigation, code layout, slot state and usage');
 await context.close();
}
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;try{browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),headless:true,args:['--no-sandbox']});await scenario(browser,false);await scenario(browser,true);}finally{await browser?.close();server.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
