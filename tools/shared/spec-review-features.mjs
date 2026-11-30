const patterns = {
  geometry: /外形|外观|外径|截面|轮廓|柱|锥|台面|厚度|直径|半径|\d\s*(?:mm|cm|毫米)/i,
  mechanism: /机构|弹簧|旋钮|铰链|关节|丝杆|转轴|锁扣|导轨|单刚体|齿轮|同一个刚体/,
  moving_parts: /关节|可动|活动部件|可拆|旋转|滑动|伸缩|铰链|连杆|转轴|拔出|同一个刚体|单刚体/,
  interactions: /交互|抓取|夹持|按压|推拉|旋开|拔出|放置|握持|抬起|转动/,
  visual_design: /透明|造型|轮廓|纹理|几何|表面|锥面|棱|窗口|漆面|视觉|外观/
};
const signals = {
  geometry: {round_section:/圆柱|圆杆|圆管/, faceted_section:/六棱|三棱|多棱/, taper:/锥形|锥面|削尖/},
  mechanism: {hinge:/铰链|铰接/, guided_slide:/导轨|滑轨/, spring:/弹簧/, latch:/锁扣|卡扣/},
  moving_parts: {explicit_no_joints:/无活动关节|无活动件|无可动部件/, detachable_mentioned:/可拆|可取下/, articulated_mentioned:/铰链|铰接/},
  interactions: {grasp:/抓取|夹持|握持/, press:/按压|按下/, pull:/拉出|拔出/, twist:/旋开|旋紧|拧动/},
  visual_design: {transparent_section:/透明(?:的)?(?:壳|罩|罐|盖|笔杆)|透明窗口/, facets:/六棱|三棱|多棱/, window:/观察窗|视窗/}
};

export function extractSpecFeatures(markdown, references = []) {
  const content = String(markdown).split(/\r?\n/);
  const first = content[0]?.replace(/^\uFEFF/,'') === '---' ? content.indexOf('---',1) + 1 : 0;
  const fields = Object.fromEntries(Object.keys(patterns).map(key => [key, {state:'needs_evidence', excerpts:[], mentions:[]}]));
  const sources = new Map();
  for (const ref of references) if (/^https?:\/\//i.test(ref.url ?? '')) {
    sources.set(ref.url,{url:ref.url,model:ref.model??null,locator:ref.locator??null,
      state:ref.verified?'historically_verified':'unverified_reference'});
  }
  let heading = '概述';
  for (let i=first; i<content.length; i++) {
    const value=content[i].trim();
    const header=/^#{1,6}\s+(.+)/.exec(value);
    if(header){heading=header[1];continue;}
    if(!value)continue;
    for(const match of value.matchAll(/\]\((https?:\/\/[^\s)]+)\)|<(https?:\/\/[^\s>]+)>/gi)){
      const url=match[1]??match[2];
      if(!sources.has(url))sources.set(url,{url,state:'unverified_spec_link',line:i+1});
    }
    if(/参考|来源|证据/.test(heading))continue;
    for(const [key,pattern] of Object.entries(patterns)){
      const field=fields[key];
      for(const [tag,match] of Object.entries(signals[key])){
        if(match.test(value)&&!field.mentions.some(x=>x.tag===tag)) field.mentions.push({tag,line:i+1});
      }
      const interactionSection=key==='interactions'&&/交互|操作方式/.test(heading);
      if(field.excerpts.length<4&&(pattern.test(value)||interactionSection||field.mentions.some(x=>x.line===i+1))){
        field.state='candidate_from_spec';
        field.excerpts.push({line:i+1,heading,text:value});
      }
    }
  }
  return {...fields,sources:{state:sources.size?'references_present':'needs_evidence',items:[...sources.values()]}};
}
