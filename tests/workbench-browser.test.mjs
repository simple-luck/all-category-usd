import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {existsSync,readFileSync,mkdtempSync,copyFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';
import {setTimeout as wait} from 'node:timers/promises';
import {get,hash,open,write} from '../tools/shared/legacy.mjs';
import {workbenchServer} from '../tools/shared/review-workbench.mjs';

const chrome=process.env.REVIEW_CHROME??'C:/Program Files/Google/Chrome/Application/chrome.exe';
const base=join(import.meta.dirname,'../data/reports/agent-review');
const snapshots=process.env.REVIEW_SCREENSHOT_DIR;
const credentials={'x-reviewer':'browser-fixture'};
test('Chromium 逐一标注五类真实病例及刷新、编辑、导出和盲测门禁',{timeout:60000},async()=>{
  assert.ok(existsSync(chrome),'请指定 Chromium 路径 REVIEW_CHROME');
  const temp=mkdtempSync(join(tmpdir(),'catalog-ui-test-'));
  const ledgerFile=join(temp,'review.sqlite'), profile=join(temp,'chrome-profile');
  copyFileSync(join(base,'p1/review.sqlite'),ledgerFile);
  const ledger=open(ledgerFile);
  const snapshotPath=join(base,'p0/catalog.sqlite');
  const snapshot=open(snapshotPath,{readOnly:true});
  const digest=hash(readFileSync(snapshotPath));
  const server=workbenchServer({ledger,snapshot,digest,holdoutKey:'test-holdout-secret'});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  const proc=spawn(chrome,['--headless=new','--disable-gpu','--disable-background-networking','--no-sandbox','--disable-breakpad',
    '--no-first-run','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{windowsHide:true,stdio:['ignore','ignore','pipe']});
  let stderr='', ws;
  proc.stderr.on('data',d=>{stderr=(stderr+d.toString()).slice(-5000);});
  function http(route,data,headers={}){
    return fetch(origin+route,{method:data?'POST':'GET',headers:{...credentials,
      ...(data?{'content-type':'application/json','origin':origin}:{}),...headers},body:data?JSON.stringify(data):undefined});
  }
  async function retry(f){
    for(let t=0;t<120;t++){
      if(proc.exitCode!==null)throw new Error('浏览器退出 '+proc.exitCode+' '+stderr);
      try{const x=await f();if(x)return x;}catch{}await wait(100);
    }
    throw new Error('浏览器测试条件超时 '+stderr);
  }
  try{
    const visible=await (await http('/api/list')).json();
    assert.equal(visible.items.length,70);
    assert.ok(visible.items.every(c=>c.split!=='holdout'));
    const secretView=await (await http('/api/list',null,{'x-holdout-key':'test-holdout-secret'})).json();
    assert.equal(secretView.items.length,100);
    const blind=secretView.items.find(c=>c.split==='holdout').id;
    assert.equal((await http('/api/details?id='+encodeURIComponent(blind))).status,404);
    assert.equal((await http('/api/agent?id=CATEGORY_SEMANTICS%3AC021')).status,403);
    assert.equal((await http('/api/save?id=CATEGORY_SEMANTICS%3AC021',
      {status:'draft',payload:{reason:'blocked',evidence_ids:[]},base_revision:0},{origin:'http://example.invalid'})).status,400);
    const port=await retry(()=>readFileSync(join(profile,'DevToolsActivePort'),'utf8').split(/\r?\n/)[0]);
    const targets=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
    ws=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);
    await Promise.race([new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true});}),
      wait(7000,null,{ref:false}).then(()=>{throw new Error('Chromium 调试连接超时 '+stderr);})]);
    let seq=0;
    const pending=new Map();
    ws.addEventListener('message',msg=>{
      const data=JSON.parse(msg.data), cb=pending.get(data.id);
      if(cb){pending.delete(data.id);data.error?cb.reject(new Error(data.error.message)):cb.resolve(data.result);}
    });
    const cdp=(method,params={})=>Promise.race([new Promise((resolve,reject)=>{
      pending.set(++seq,{resolve,reject});ws.send(JSON.stringify({id:seq,method,params}));
    }),wait(5000,null,{ref:false}).then(()=>{throw new Error('Chromium 命令超时 '+method+' '+stderr);})]);
    async function evaluate(expression){
      const x=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
      if(x.exceptionDetails)throw new Error(x.exceptionDetails.exception?.description??x.exceptionDetails.text);
      return x.result.value;
    }
    const screenshot=async name=>{
      if(!snapshots)return;
      const image=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
      write(join(snapshots,name),Buffer.from(image.data,'base64'));
    };
    await cdp('Emulation.setDeviceMetricsOverride',{width:1400,height:1000,deviceScaleFactor:1,mobile:false});
    await cdp('Page.navigate',{url:origin});
    await retry(()=>evaluate("document.querySelector('#login-form')?.onsubmit != null"));
    const login=async()=>{
      await evaluate("document.querySelector('#reviewer').value='browser-fixture';document.querySelector('#login-form').requestSubmit()");
      await retry(()=>evaluate("!document.querySelector('#workspace').hidden"));
    };
    await login();
    await evaluate("document.querySelector('#policies').open=true");
    await retry(()=>evaluate("!!document.querySelector('#policy-list select')"));
    await evaluate("const policyChoice=document.querySelector('#policy-list select');policyChoice.selectedIndex=1;[...policyChoice.closest('section').querySelectorAll('button')].find(b=>b.textContent==='保存草稿').click()");
    await retry(()=>evaluate("document.querySelector('#message').textContent.includes('政策记录已保存')"));
    const policyResponse=await (await http('/api/policies')).json();
    assert.equal(policyResponse[0].events[0].status,'draft');
    assert.equal((await http('/api/policies',{policy_id:policyResponse[0].id,card_hash:policyResponse[0].card_hash,
      policy_hash:policyResponse[0].policy_hash,revision:1,status:'approved',choice:policyResponse[0].options[0]})).status,400);
    async function select(id){
      await evaluate(`document.querySelector('#case-list').value=${JSON.stringify(id)};document.querySelector('#case-list').dispatchEvent(new Event('change'))`);
      await retry(()=>evaluate(`selected?.id===${JSON.stringify(id)}`));
    }
    async function fill(fields,status='submitted'){
      await evaluate(`(()=>{const form=document.querySelector('#case form');for(const [k,v] of Object.entries(${JSON.stringify(fields)})){
        form.elements.namedItem(k).value=v; form.elements.namedItem(k).dispatchEvent?.(new Event('change',{bubbles:true}));
      }form.querySelector('[name=evidence_ids]').checked=true; const labels={draft:'保存草稿',submitted:'提交人工初判',needs_evidence:'标记待查证',finalized:'定稿人工标注'};
      [...form.querySelectorAll('button')].find(b=>b.textContent===labels[${JSON.stringify(status)}]).click()})()`);
      await retry(()=>evaluate("document.querySelector('#message').textContent.includes('已写入审核账本')"));
    }
    await select('CATEGORY_SEMANTICS:C021');
    assert.equal(await evaluate("document.querySelector('#case pre')===null"),true);
    const penCard=await (await http('/api/case?id=CATEGORY_SEMANTICS%3AC021')).json();
    assert.equal(penCard.evidence_draft_version,'draft-20261123-p1.2');
    assert.ok(penCard.taxonomy.designs.some(d=>d.title==='Pentel EnerGel RTX'&&d.url));
    assert.equal(await evaluate("document.querySelector('#case details[open] summary').textContent"),'典型实物设计');
    assert.match(await evaluate("document.querySelector('#case').innerText"),/现实定义[\s\S]*需对照的类别[\s\S]*合并或降为款式前要核对的影响[\s\S]*填写你的判断/);
    assert.doesNotMatch(await evaluate("document.querySelector('#case').innerText"),/variant_candidate/);
    await screenshot('workbench-category.png');
    await fill({action:'keep',reason:'浏览器测试草稿'},'draft');
    await cdp('Page.reload');
    await retry(()=>evaluate("document.querySelector('#login-form')?.onsubmit != null"));
    await login();
    assert.equal(await evaluate("selected.id"),'CATEGORY_SEMANTICS:C021');
    assert.equal(await evaluate("document.querySelector('[name=reason]').value"),'浏览器测试草稿');
    await fill({action:'keep',reason:'浏览器测试重新打开并提交'});
    assert.equal((await http('/api/agent?id=CATEGORY_SEMANTICS%3AC021')).status,200);
    await fill({action:'keep',reason:'浏览器测试人工定稿'},'finalized');
    await select('CATEGORY_SEMANTICS:C390');
    await evaluate("const f390=document.querySelector('#case form');f390.elements.action.value='move';f390.dispatchEvent(new Event('change'));const t390=f390.querySelector('[aria-label=搜索真实目标类别]');t390.value='C093';t390.dispatchEvent(new Event('input'))");
    await retry(()=>evaluate("!!document.querySelector('[name=target_category_id] option[value=C093]')"));
    await evaluate("document.querySelector('[name=target_category_id]').value='C093';document.querySelector('[name=target_category_id]').dispatchEvent(new Event('change',{bubbles:true}))");
    assert.match(await evaluate("document.querySelector('#case').innerText"),/将挂到/);
    await evaluate("f390.elements.action.value='subtype';f390.elements.placement_kind.value='attribute';f390.dispatchEvent(new Event('change'))");
    assert.match(await evaluate("document.querySelector('#case').innerText"),/将作为这个类型的筛选属性/);
    await fill({target_category_id:'C093',action:'subtype',placement_kind:'attribute',reason:'测试保留属性与目标预览'},'draft');
    await select('SCOPE_BOUNDARY:C1121');
    await fill({project_scope:'pending',asset_identity:'pending',separately_counted:'pending',
      component_rigid_body:'depends_on_spec',reason:'测试四个判断维度'});
    await select('QCODE_VALIDITY:ruler_triangular_scale');
    await screenshot('workbench-q.png');
    await fill({qcode:'Q1257896',action:'exact',reason:'测试核对实体候选及来源状态'});
    await select('ASSET_DEDUP_VARIANT:coffee_grinder_cradle/coffee_grinder_doser');
    assert.match(await evaluate("document.querySelector('#case').innerText"),/手柄托架/);
    await fill({action:'same',canonical_asset_id:'coffee_grinder_cradle',reason:'测试同款主资产必填'});
    await select('SPEC_QA:food_processor_spiral@1');
    assert.doesNotMatch(await evaluate("document.querySelector('#case').innerText"),/规格须为 UTF-8/);
    await evaluate("[...document.querySelectorAll('#case summary')].find(e=>e.textContent.startsWith('阅读规格')).click()");
    await screenshot('workbench-spec.png');
    const paragraph=await evaluate("[...document.querySelectorAll('[name=paragraph_id] option')].find(o=>o.value).value");
    await fill({action:'needs_changes',paragraph_id:paragraph,reason:'测试指定段落和内容版本'});
    await cdp('Page.setDownloadBehavior',{behavior:'allow',downloadPath:resolve(temp)});
    await evaluate("document.querySelector('#export').click()");
    const exported=await retry(()=>JSON.parse(readFileSync(join(temp,'审核记录.json'),'utf8')));
    assert.equal(exported.events.length,8);
    assert.equal(exported.events.filter(e=>e.case_id==='CATEGORY_SEMANTICS:C021').length,3);
    assert.equal(exported.gold_candidates[0].gold_status,'pending_policy_and_calibration');
    assert.equal(exported.events.find(e=>e.case_id.startsWith('SPEC_QA')).spec_sha256.length,64);
    const penEvent=exported.events.find(e=>e.case_id==='CATEGORY_SEMANTICS:C021'&&e.status==='submitted');
    assert.equal(penEvent.payload.evidence_refs[0].id,'pen-study:rsvp');
    assert.equal(penEvent.payload.evidence_draft_version,'draft-20261123-p1.2');
    assert.equal(exported.events.find(e=>e.case_id.startsWith('ASSET_DEDUP')).payload.comparison_spec_versions.length,2);
    assert.equal(exported.events.find(e=>e.case_id.startsWith('SCOPE')).payload.asset_identity,'pending');
    assert.equal(exported.events.find(e=>e.case_id==='CATEGORY_SEMANTICS:C390').payload.placement_kind,'attribute');
    assert.equal(get(ledger,'SELECT count(*) n FROM audit_labels').n,0);
    assert.equal(get(ledger,'SELECT count(*) n FROM audit_cases').n,100);
  } finally {
    ws?.close();proc.kill();
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
    ledger.close();snapshot.close();
    try{rmSync(temp,{recursive:true,force:true,maxRetries:6,retryDelay:100});}catch{}
  }
});
