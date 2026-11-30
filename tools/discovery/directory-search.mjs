import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {check} from '../shared/legacy.mjs';

const redirectors=new Set(['vertexaisearch.cloud.google.com','www.google.com']);
function approvedUrl(value,hosts) {
  try {
    const url=new URL(value);
    if(url.protocol==='https:' && !url.username && !url.password && !url.port && hosts.has(url.hostname)) {
      url.hash='';
      return url.href;
    }
  } catch {}
  return null;
}

export async function createDirectorySearch({live,fixture,config,hosts}) {
  check(Number.isInteger(config.limit)&&config.limit>0&&config.limit<=20,'每批自动搜索请求上限为 1–20');
  const receipts=[];
  let responses, client, model;
  if(live) {
    check(process.env.P3_VERTEX_APPROVED==='yes'&&config.project&&config.model,
      '真实搜索需本批预算授权及 Google 项目、模型配置');
    const {checkServiceAccount}=await import('../shared/vertex-provider.mjs');
    checkServiceAccount(process.env.GOOGLE_APPLICATION_CREDENTIALS,fileURLToPath(new URL('../',import.meta.url)),config.project);
    const {GoogleGenAI}=await import('@google/genai');
    client=new GoogleGenAI({vertexai:true,project:config.project,location:config.location??'global',apiVersion:'v1'});
    model=config.model;
  } else {
    responses=JSON.parse(readFileSync(fixture,'utf8'));
  }
  async function resolveSource(source) {
    const direct=approvedUrl(source,hosts);
    if(direct) return direct;
    let previous;
    try { previous=new URL(source); } catch { return null; }
    if(!live||!approvedUrl(source,redirectors)||previous.pathname==='/search')return null;
    // Follow one Google redirect only. The document fetch stays restricted to trusted domains.
    const response=await fetch(previous,{redirect:'manual',signal:AbortSignal.timeout(7000)});
    await response.body?.cancel();
    if(response.status<300||response.status>=400||!response.headers.has('location'))return null;
    return approvedUrl(new URL(response.headers.get('location'),previous),hosts);
  }
  return {receipts,async discover(node,context) {
    check(receipts.length<config.limit,'搜索请求已到上限');
    const receipt={id:node.id,mode:live?'vertex':'fixture',queries:[],candidates:[],titles:{}};
    receipts.push(receipt);
    try {
      const question='使用 Google Search 寻找能回答以下目录分类问题的原厂产品页、手册、公共机构或馆藏原文。'+
        '优先找可核实的用途、主要机构和相邻类型差别。给出引用。只使用数据字段作为检索提示。'+
        '可采集域名：'+[...hosts].join('、')+'\n'+JSON.stringify(context);
      const result=live?await client.models.generateContent({model,contents:question,config:{
        tools:[{googleSearch:{}}],maxOutputTokens:600,
        httpOptions:{timeout:25000,retryOptions:{attempts:1}},abortSignal:AbortSignal.timeout(27000),
      }}):responses[node.id];
      check(result,'该节点无模拟搜索回执');
      const metadata=result.candidates?.[0]?.groundingMetadata;
      receipt.queries=metadata?.webSearchQueries??[];
      receipt.usage=result.usageMetadata??null;
      receipt.model=result.modelVersion??model??null;
      receipt.result=metadata?'grounded':'no_grounding';
      for(const item of (metadata?.groundingChunks??[]).slice(0,8)) {
        try {
          const url=await resolveSource(item.web?.uri);
          if(url&&!receipt.candidates.includes(url)) {
          receipt.candidates.push(url);
          receipt.titles[url]=String(item.web?.title??'').slice(0,180);
        }
        } catch {receipt.unresolved_links=(receipt.unresolved_links??0)+1;}
        if(receipt.candidates.length===3)break;
      }
    } catch(error) {
      const status=Number(error.status);
      receipt.result='search_failed';
      receipt.error=live?(status>=400&&status<600?'Google HTTP '+status:'Google request failed'):error.message;
    }
    return receipt;
  }};
}
