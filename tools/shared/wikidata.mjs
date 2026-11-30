import {existsSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout} from 'node:timers/promises';
import {check,validQ,write} from './legacy.mjs';

export async function lookup(qcodes,cache,{online=false,fetcher=fetch,pause=setTimeout}={}) {
  const unique = [...new Set(qcodes)];
  check(unique.length > 0 && unique.length <= 10 && unique.every(validQ),'每次可查 1–10 条有效 Q，避免批量请求');
  const output = [];
  for (const q of unique) {
    const path = join(cache,q+'.json');
    if (existsSync(path)) {
      const record = JSON.parse(readFileSync(path,'utf8'));
      check(record.qcode === q,'缓存 Q 不一致 '+q);
      output.push(record);
      continue;
    }
    const url = 'https://www.wikidata.org/wiki/'+q;
    let lastError = null, entity;
    if (online) {
      for (let attempt=0; attempt<3; attempt++) {
        await pause(1000*(attempt+1));
        try {
          const response = await fetcher('https://www.wikidata.org/wiki/Special:EntityData/'+q+'.json',{
            signal:AbortSignal.timeout(8000),headers:{'User-Agent':'DailyAssetCatalog/1.0 (manual low-volume Wikidata review)'}
          });
          if (response.status === 404) break;
          if (!response.ok) { lastError='HTTP '+response.status; continue; }
          entity = (await response.json()).entities?.[q];
          break;
        } catch (error) { lastError=error.message; }
      }
    }
    if (!entity || entity.missing !== undefined || entity.id !== q) {
      output.push({qcode:q,url,status:'pending',reason:lastError ?? (online ? '未获得指定实体' : '离线且无缓存')});
      continue;
    }
    const label = values => values?.zh?.value ?? values?.en?.value ?? null;
    const claims = property => (entity.claims?.[property] ?? []).filter(c => c.rank !== 'deprecated')
      .map(c => c.mainsnak?.datavalue?.value?.id).filter(validQ);
    const record = {qcode:q,url,status:'pending_review',label:label(entity.labels),description:label(entity.descriptions),
      subclass_of:claims('P279'),instance_of:claims('P31'),retrieved_at:new Date().toISOString()};
    write(path,JSON.stringify(record,null,2)+'\n');
    output.push(record);
  }
  return output;
}
