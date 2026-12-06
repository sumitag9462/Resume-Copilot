// Local browser regression runner. All account, document and provider data is synthetic.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { createRequire } = require('node:module');
const backend = createRequire(require.resolve('../ai-resume-backend/package.json'));
const frontend = createRequire(require.resolve('../ai-resume-frontend/package.json'));
const { chromium } = require('playwright-core');
const { MongoMemoryServer } = backend('mongodb-memory-server');
let mongo, server, vite, browser, page, temp;
const failures = [];
const errors = [];
let api, base, invalid = false, hasContext = false, providerCalls = 0;
const question = { question:'Explain fixture design.',expectedAnswer:'Describe the synthetic implementation.',type:'Technical',difficulty:'Medium' };
const outputs = {
  atsScore:83,overallScore:84,suggestions:['Fixture ATS advice'],isValid:true,matchScore:76,summary:'Fixture role alignment',
  coverLetter:'Dear hiring team, my software engineering experience matches this fixture opportunity.',
  enhanced:'Built the fixture service.',improvedResume:'Fixture rebuilt document with engineering experience, skills, and project contributions.',
  questions:[question],winner:'Resume A',atsComparison:'Fixture ATS comparison',readabilityComparison:'Readable',keywordComparison:'Equivalent',
  detailedFeedback:'Fixture document comparison',recommendation:'Use the first version.',
  emailSubject:'Fixture Outreach Subject',emailBody:'Dear Hiring Team, reaching out regarding my engineering background.',linkedinMessage:'Hi, excited to connect about the Backend role.'
};
async function check(name, run) {
  try { await run(); console.log('PASS',name); }
  catch (error) { failures.push(name); console.error('FAIL',name, error.message.split('\n')[0]); }
}
async function run() {
  temp = await fs.mkdtemp(path.join(os.tmpdir(),'copilot-browser-'));
  mongo = await MongoMemoryServer.create();
  Object.assign(process.env,{NODE_ENV:'test',MONGO_URI:mongo.getUri(),JWT_SECRET:crypto.randomUUID(),JWT_RESET_SECRET:crypto.randomUUID(),
    UPLOAD_DIRECTORY:temp,GEMINI_API_KEY:'fixture',GOOGLE_CLIENT_ID:'fixture'});
  for (const key of ['BREVO_API_KEY','EMAIL_USER','EMAIL_PASS','CUSTOM_DNS_SERVERS']) delete process.env[key];
  backend('./services/KeyManager').getGenAIInstance = () => ({getGenerativeModel: config => ({
    generateContent: async prompt => {
      providerCalls++;
      const validation=String(prompt).includes('strict input validator');
      return {response:{text:()=>JSON.stringify(validation ? {isValid:true} : invalid ? {unrelated:true} : outputs)}};
    },
    startChat: () => ({sendMessageStream: async () => {
      hasContext=String(config.systemInstruction).includes("USER'S RESUME:");
      return {stream:[{text:()=>'Fixture reply'}]};
    }})
  })});
  const mongoose = backend('mongoose');
  await mongoose.connect(mongo.getUri());
  // localhost:3000 is the allowlisted browser origin; strictPort avoids testing another service.
  server = backend('./app').listen(0,'127.0.0.1');
  await new Promise(r=>server.once('listening',r));
  api='http://127.0.0.1:'+server.address().port+'/api';
  const {createServer} = await import(frontend.resolve('vite').replace('/index.cjs','/dist/node/index.js'));
  process.chdir(path.resolve(__dirname,'../ai-resume-frontend'));
  vite=await createServer({root:path.resolve(__dirname,'../ai-resume-frontend'),envDir:false,
    define:{'import.meta.env.VITE_API_URL':JSON.stringify(api)},server:{host:'127.0.0.1',port:3000,strictPort:true}});
  await vite.listen();base='http://localhost:3000';
  browser=await chromium.launch({executablePath:process.env.CHROME_BIN || undefined,headless:true});
  const context=await browser.newContext({viewport:{width:1500,height:960}});
  context.setDefaultTimeout(7000);
  page=await context.newPage();
  await context.route('**/*',r=>[base,new URL(api).origin].includes(new URL(r.request().url()).origin)?r.continue():r.abort());
  page.on('pageerror',err=>errors.push(err.name));
  if(process.env.QA_TRACE) page.on('response',r=>{if(r.url().startsWith(api+'/')) console.log('HTTP',r.request().method(),new URL(r.url()).pathname,r.status());});
  const goto=p=>page.goto(base+p);
  const visible=s=>page.getByText(s,{exact:false}).first().waitFor();
  const submit=()=>page.locator('form button[type=submit],form button:not([type])').last().click();
  const email='browser@example.invalid', password='Qx1!'+crypto.randomUUID(), updatedPwd='Sx1!'+crypto.randomUUID(), replacement='Rx1!'+crypto.randomUUID();
  const otp=()=>backend('./controllers/authController')._getLastTestOtp(email);
  let token, first;
  const request=(route,options={})=>fetch(api+route,{...options,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'}});
  const sessions=async()=>(await request('/copilot/sessions')).json();
  await goto('/register');
  for (const [label,val] of [['Jane Doe','QA Candidate'],['name@example.com',email],['At least 8 characters',password],['Repeat your password',password]]) await page.getByPlaceholder(label).fill(val);
  await submit();await page.waitForURL('**/verify-email**');
  for(let i=0;i<6;i++)await page.getByLabel('Digit '+(i+1)).fill(otp()[i]);
  await submit();await page.waitForURL('**/dashboard');await page.reload();await visible('Welcome back');
  token=await page.evaluate(()=>localStorage.token);console.log('PASS registration, verification and reloaded dashboard');
  const upload=async name=>{
    const listed=page.waitForResponse(r=>r.url().endsWith('/resume/all'));
    await goto('/resumes');await listed;await visible('Upload Resume');
    if(name==='QA-B.docx') await page.getByText('QA-A.docx',{exact:true}).waitFor();
    if(!await page.getByRole('button',{name:'Browse files'}).isVisible()) await page.getByRole('button',{name:'Upload Resume',exact:true}).first().click();
    await page.getByRole('button',{name:'Browse files'}).focus();
    const chooser=page.waitForEvent('filechooser');await page.keyboard.press('Enter');
    await (await chooser).setFiles({name,mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      buffer:await fs.readFile(backend.resolve('./tests/fixtures/sample.docx'))});
    await page.getByRole('button',{name:'Browse files'}).waitFor({state:'detached'});
    const uploaded=page.waitForResponse(r=>r.url().endsWith('/resume/upload'));
    await page.locator('button').filter({hasText:/^Upload Resume$/}).last().click();assert.equal((await uploaded).status(),201);await visible(name);
  };
  await upload('QA-A.docx');
  const form = new FormData();
  form.append('resume', new Blob([await fs.readFile(backend.resolve('./tests/fixtures/sample.pdf'))], {type:'application/pdf'}), 'QA-B.pdf');
  assert.equal((await fetch(api+'/resume/upload',{method:'POST',headers:{Authorization:'Bearer '+token},body:form})).status,201);
  await page.reload();await visible('QA-A.docx');
  first=(await(await request('/resume/all')).json()).resumes.find(x=>x.originalName==='QA-A.docx');
  console.log('PASS keyboard file picker, upload and library reload');
  await check('private download matches fixture bytes',async()=>{
    const pending=page.waitForEvent('download');await page.getByText('Download original',{exact:true}).first().click();
    const dl=await pending;
    const original=await fs.readFile(backend.resolve('./tests/fixtures/sample.' + (dl.suggestedFilename().endsWith('.pdf') ? 'pdf' : 'docx')));
    assert.deepEqual(await fs.readFile(await (await pending).path()),original);
  });
  await check('ATS result and persisted dashboard',async()=>{await goto('/analyzer');await page.locator('select').last().selectOption(first._id);
    await page.getByRole('button',{name:/Run Deep Scan/}).click();await visible('Fixture ATS advice');await goto('/dashboard');await visible('83%');});
  const jd='Software engineer with experience designing, testing and maintaining distributed Node.js and MongoDB applications.';
  await check('JD match',async()=>{await goto('/jd-match');await page.locator('textarea').fill(jd);await submit();await visible('Fixture role alignment');});
  await check('cover letter',async()=>{await goto('/cover-letter');await page.getByPlaceholder(/Swiggy/).fill('Fixture Co');await page.locator('textarea').fill(jd);await submit();await visible('Dear hiring team');});
  await check('bullet enhancement',async()=>{await goto('/resume-boost');await page.getByPlaceholder(/Paste single bullet/).fill('Built the service');await submit();await visible('Built the fixture service.');});
  await check('resume reconstruction',async()=>{await goto('/resume-boost');await page.getByRole('button',{name:/rebuild/i}).first().click();await page.locator('form select').selectOption(first._id);await submit();await visible('Fixture rebuilt document');});
  await check('resume comparison',async()=>{await goto('/resume-comparison');await page.locator('form select').first().waitFor();await submit();await visible('Fixture ATS comparison');});
  await check('cold outreach generation',async()=>{await goto('/outreach');await page.getByLabel(/Target Role/i).fill('Backend Engineer');
    await page.getByLabel(/Target Company/i).fill('Fixture Co');await submit();await visible('Fixture Outreach Subject');});
  await check('interview practice, regenerate and history reload',async()=>{await goto('/interview-prep');await page.locator('select[name=resumeId]').selectOption(first._id);
    await page.getByLabel('Target role').fill('QA Engineer');await page.getByRole('button',{name:'Generate questions'}).click();await visible(question.question);
    await page.reload();await page.getByRole('button',{name:'QA Engineer',exact:true}).click();await visible(question.question);
    const regen=page.waitForResponse(r=>r.url().endsWith('/interview/regenerate'));
    await page.getByRole('button',{name:/Regenerate set/i}).click();assert.equal((await regen).status(),200);await visible(question.question);});
  await check('settings profile update and password change preserve active session while revoking old token',async()=>{await goto('/settings');
    await page.getByLabel(/Location/i).fill('Bengaluru');
    const saved=page.waitForResponse(r=>r.url().endsWith('/user/profile') && r.request().method()==='PUT');
    await page.getByRole('button',{name:/Save Profile/i}).click();assert.equal((await saved).status(),200);
    await visible('Profile updated successfully!');
    await page.reload();assert.equal(await page.getByLabel(/Location/i).inputValue(),'Bengaluru');
    await page.getByRole('tab',{name:'Security'}).click();
    await page.getByLabel('Current Password',{exact:true}).fill(password);
    await page.getByLabel('New Password',{exact:true}).fill(updatedPwd);
    await page.getByLabel('Confirm New Password').fill(updatedPwd);
    const oldToken=token;
    const pwdResp=page.waitForResponse(r=>r.url().endsWith('/user/password') && r.request().method()==='PUT');
    await page.getByRole('button',{name:/Update Password/i}).click();assert.equal((await pwdResp).status(),200);
    await page.waitForFunction(prev=>localStorage.token && localStorage.token !== prev, oldToken);
    await page.reload();await visible('Profile Overview');
    token=await page.evaluate(()=>localStorage.token);
    assert.notEqual(token,oldToken);
    assert.equal((await fetch(api+'/auth/me',{headers:{Authorization:'Bearer '+oldToken}})).status,401);
  });
  await check('selected resume context and durable chat continuation',async()=>{await goto('/copilot');await page.getByLabel('Résumé context').selectOption(first._id);
    const send=async text=>{await page.waitForFunction(()=>{const t=document.querySelector('textarea');return t && !t.disabled;});await page.locator('textarea').fill(text);await page.locator('textarea').press('Enter');await page.waitForFunction(()=>!document.querySelector('[aria-label="Stop response"]'));};
    await send('First fixture turn');await visible('Fixture reply');
    const list=await sessions();const id=list[0]._id;
    await page.reload();await page.getByText('First fixture turn',{exact:true}).first().click();
    await page.waitForFunction(id=>document.querySelector('label select')?.value === id,first._id);
    assert.equal(await page.getByLabel('Résumé context').inputValue(),first._id);await visible('Fixture reply');await send('Second fixture turn');
    await page.waitForFunction(()=>document.body.innerText.split('Fixture reply').length>=3);
    const saved=await(await request('/copilot/sessions/'+id)).json();
    assert.deepEqual(saved.messages.map(m=>m.content),['First fixture turn','Fixture reply','Second fixture turn','Fixture reply']);assert(hasContext);
  });
  await check('concurrent browser tabs preserve both turns',async()=>{
    const second=await context.newPage();
    try {
      await second.goto(base+'/copilot');
      await second.getByText('First fixture turn',{exact:true}).first().click();
      await second.getByText('Second fixture turn',{exact:true}).waitFor();
      const send = async (tab,text) => {
        await tab.waitForFunction(()=>{const t=document.querySelector('textarea');return t && !t.disabled;});
        await tab.locator('textarea').fill(text);
        const chatDone=tab.waitForResponse(r=>r.url().endsWith('/copilot/chat') && r.status()===200);
        const synced=tab.waitForResponse(r=>/\/copilot\/sessions\/[0-9a-f]+$/i.test(r.url()) && r.request().method()==='GET' && r.status()===200);
        await tab.locator('textarea').press('Enter');
        await chatDone;
        await synced;
      };
      await Promise.all([send(page,'Distinct tab A'), send(second,'Distinct tab B')]);
      const detail=await(await request('/copilot/sessions/'+(await sessions())[0]._id)).json();
      assert.equal(detail.messages.length,8);
      assert.equal(new Set(detail.messages.map(m=>m.id)).size,8);
      for(const text of ['Distinct tab A','Distinct tab B'])assert.equal(detail.messages.filter(m=>m.content===text).length,1);
    } finally {await second.close();}
  });
  await check('invalid provider reply rejected without history',async()=>{await goto('/analyzer');await page.locator('form select').selectOption(first._id);
    await backend('./models/ArenaHistory').deleteMany({feature:'ats_analysis'});
    const count=await backend('./models/ArenaHistory').countDocuments();invalid=true;
    try{const pending=page.waitForResponse(r=>r.url().endsWith('/arena/run'));await page.getByRole('button',{name:/Run Deep Scan/}).click();
      assert.equal((await pending).status(),502);
      assert.equal(await backend('./models/ArenaHistory').countDocuments(),count);
    }finally{invalid=false;}
  });
  await check('delete resume and linked data',async()=>{await goto('/resumes');await visible('QA-A.docx');
    const remove=page.locator('div.group').filter({has:page.getByText('QA-A.docx',{exact:true})}).getByTitle('Delete resume').last();
    page.once('dialog',d=>d.accept());await remove.click({force:true});await page.getByText('QA-A.docx',{exact:true}).waitFor({state:'detached'});
    await page.reload();await visible('QA-B.pdf');
    assert.equal(await backend('./models/InterviewHistory').countDocuments({sourceResume:first._id}),0);
    assert.equal(await backend('./models/CopilotSession').countDocuments({sourceResume:first._id}),0);
    assert.equal((await request('/resume/'+first._id+'/file')).status,404);
  });
  await check('command palette keyboard navigation and responsive/axe accessibility across routes',async()=>{
    await page.setViewportSize({width:1500,height:960});
    await goto('/dashboard');
    const isMac = process.platform === 'darwin';
    await page.keyboard.press(isMac ? 'Meta+k' : 'Control+k');
    await page.getByRole('dialog',{name:/command palette/i}).waitFor();
    await page.keyboard.press('Escape');
    const routesToAudit=['/dashboard','/resumes','/copilot','/analyzer','/interview-prep','/outreach','/settings'];
    const allViolations=[];
    for(const vp of [{width:320,height:568},{width:390,height:844},{width:768,height:1024}]){
      await page.setViewportSize(vp);
      for(const routePath of routesToAudit){
        await goto(routePath);
        await page.locator('main h1, main h2').first().waitFor();
        await page.waitForTimeout(vp.width===390?800:250);
        const widths=await page.evaluate(()=>[document.documentElement.scrollWidth,window.innerWidth]);
        assert(widths[0]<=widths[1],`Horizontal overflow on ${routePath} at ${vp.width}px: ${widths[0]} > ${widths[1]}`);
        if(vp.width===390){
          await page.addScriptTag({path:require.resolve('axe-core/axe.min.js')});
          const result=await page.evaluate(()=>axe.run(document,{runOnly:['wcag2a','wcag2aa','wcag21aa']}));
          for(const v of result.violations){
            allViolations.push(`${routePath} -> ${v.id} (${v.nodes.length}): ${v.nodes.slice(0,2).map(n=>n.target.join(' ')).join('; ')}`);
          }
        }
      }
    }
    if(allViolations.length) throw new Error(allViolations.join(' | '));
    console.log('Responsive (320/390/768px) & axe scan passed across routes:',routesToAudit.join(', '));
    await page.setViewportSize({width:1500,height:960});
  });
  await check('logout, password recovery and login',async()=>{
    await page.setViewportSize({width:1500,height:960});await goto('/dashboard');await page.getByTitle('Sign Out').first().click();await page.waitForURL('**/login');
    await goto('/forgot-password');await page.getByPlaceholder('name@example.com').fill(email);await submit();
    await page.getByPlaceholder('123456').waitFor();await page.getByPlaceholder('123456').fill(otp());await submit();await page.waitForURL('**/reset-password/**');
    await page.getByPlaceholder('At least 8 characters').fill(replacement);await page.getByPlaceholder('Repeat your new password').fill(replacement);await submit();await page.waitForURL('**/login');
    await page.getByPlaceholder('name@example.com').fill(email);await page.locator('input[type=password]').fill(replacement);await submit();await page.waitForURL('**/dashboard');});
  await check('no unhandled browser errors',async()=>assert.deepEqual(errors,[]));
  console.log('Synthetic calls',providerCalls);
  if(failures.length)throw new Error('Failed journeys: '+failures.join(', '));
}
run().catch(e=>{console.error(e.message);process.exitCode=1;}).finally(async()=>{
  await browser?.close();await vite?.close();if(server){server.closeAllConnections();await new Promise(r=>server.close(r));}
  await backend('mongoose').disconnect();await mongo?.stop();if(temp)await fs.rm(temp,{recursive:true,force:true});
});
