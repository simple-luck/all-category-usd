import {readFileSync} from 'node:fs';
import {open,hash,check} from './src/legacy.mjs';
import {workbenchServer} from './src/review-workbench.mjs';

const root='asset_catalog/reports/agent-review/';
const args=process.argv.slice(2);
check(args.length%2===0,'使用 --port 8787，可指定 --ledger、--snapshot 和 --manifest');
const opts=Object.fromEntries(Array.from({length:args.length/2},(_,i)=>[args[2*i],args[2*i+1]]));
const snap=opts['--snapshot']??root+'p0/catalog.sqlite';
const digest=hash(readFileSync(snap));
check(digest===JSON.parse(readFileSync(opts['--manifest']??root+'p0/manifest.json','utf8')).snapshot_sha256,'快照哈希不匹配');
const ledgerPath=opts['--ledger']??root+'p1/review.sqlite';
check(readFileSync(ledgerPath).subarray(0,16).toString()==='SQLite format 3\0','需使用已有审核账本');
const ledger=open(ledgerPath),snapshot=open(snap,{readOnly:true});
const app=workbenchServer({ledger,snapshot,digest,
  holdoutKey:opts['--legacy-holdout']==='true'?process.env.REVIEW_HOLDOUT_KEY??'':'',
  policyOwnerKey:process.env.REVIEW_POLICY_OWNER_KEY??''});
app.listen(Number(opts['--port']??8787),'127.0.0.1',()=>console.log('审核工作台 http://127.0.0.1:'+app.address().port));
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>app.close(()=>{ledger.close();snapshot.close();}));
