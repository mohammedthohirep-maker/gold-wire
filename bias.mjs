import {writeFile} from 'node:fs/promises';

// Public news and economic series. No price charts or trading signals are used.
const searches = {
  Gold: '("gold prices" OR "gold bullion" OR XAUUSD)',
  Dollar: '("US dollar index" OR "dollar index" OR DXY)',
  Yields: '("US Treasury yields" OR "US real yields" OR "10 year Treasury yield")',
  Rates: '("Federal Reserve" OR FOMC) (rates OR monetary policy)',
  Inflation: '("US inflation" OR "US CPI" OR "PCE inflation" OR "US producer prices")',
  Jobs: '("US jobs report" OR "US payrolls" OR "US unemployment" OR "US job openings")',
  Growth: '("US GDP" OR "US retail sales" OR "US economic growth" OR "US manufacturing PMI")',
  Safety: '(gold OR bullion) (geopolitical OR war OR sanctions OR safe haven)',
  Demand: '("central bank gold buying" OR "central bank gold purchases" OR "gold ETF flows")',
  Global: '("European Central Bank" OR "Bank of Japan" OR "Bank of England") (rates OR policy)'
};
const series = [
  ['DGS10','US 10-year yield','%','rate'], ['DFII10','US 10-year real yield','%','rate'],
  ['DTWEXBGS','Broad US dollar index','index','index'], ['FEDFUNDS','US policy rate, monthly','%','rate'],
  ['CPIAUCSL','US consumer prices','% year over year','yoy'],
  ['PCEPI','US PCE prices','% year over year','yoy'],
  ['UNRATE','US unemployment','%','rate'], ['PAYEMS','US payroll change','thousand jobs','jobs'],
  ['GDPC1','US real GDP growth','% annual rate','gdp']
];
const esc = s => String(s||'').replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi,(_,v)=>{
  const n={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '}[v.toLowerCase()];
  if(n!==undefined)return n;
  const k=v[1]?.toLowerCase()==='x'?parseInt(v.slice(2),16):Number(v.slice(1));
  return k>0&&k<=0x10ffff?String.fromCodePoint(k):'';
});
function field(xml,tag) {
  const m=xml.match(new RegExp('<'+tag+'(?:\\s[^>]*)?>([\\s\\S]*?)</'+tag+'>','i'));
  return esc((m?.[1]||'').replace(/^<!\[CDATA\[|\]\]>$/g,'').replace(/<[^>]*>/g,'')).trim();
}
async function get(url) {
  const r=await fetch(url,{signal:AbortSignal.timeout(18000),headers:{'User-Agent':'GoldWire/1.0 public news reader'}});
  if(!r.ok)throw Error('HTTP '+r.status);
  return r.text();
}
export function parseRss(xml,topic) {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)].map(([,x])=>{
    const source=field(x,'source')||'News publisher';
    let title=field(x,'title');
    if(title.endsWith(' - '+source))title=title.slice(0,-source.length-3);
    const date=Date.parse(field(x,'pubDate')), url=field(x,'link');
    return {title,source,url,topic,published:Number.isFinite(date)?new Date(date).toISOString():null};
  }).filter(x=>x.title&&x.published&&/^https:\/\//i.test(x.url));
}
const uncertain=/\b(could|might|may|will|forecast|forecasts|outlook|prediction|predicts|ahead of|watch for|what if|why|how|can|would|expected to)\b|\?/i;
// Narrow headline rules. A topic gets at most one vote in each direction.
export function classify(title,topic) {
  const t=title.toLowerCase();
  if(uncertain.test(t)||/technical analysis|chart|support level|resistance level|buy signal|sell signal|little changed|unchanged|dollar-driven|last year|this year|months ago|year ago/.test(t))return null;
  const rules=[
    ['Dollar', /\b(?:us dollar index|dollar index|dxy)\s+(?:is |was )?(?:rises?|rose|rallies|gains?|strengthens?|climbs?|surges?|higher)\b/, -1,'A stronger dollar can make gold cost more for buyers using other currencies.'],
    ['Dollar', /\b(?:us dollar index|dollar index|dxy)\s+(?:is |was )?(?:falls?|fell|drops?|weakens?|slips?|sinks?|lower)\b/, 1,'A weaker dollar can make gold cheaper for buyers using other currencies.'],
    ['Yields', /\b(?:u\.?s\.? )?(?:treasury yields?|real yields?|10.year treasury yield)\s+(?:are |were |is |was )?(?:rises?|rose|climbs?|surges?|gains?|higher|jumps?)\b/, -1,'Higher bond yields can make bonds more attractive than gold.'],
    ['Yields', /\b(?:u\.?s\.? )?(?:treasury yields?|real yields?|10.year treasury yield)\s+(?:are |were |is |was )?(?:falls?|fell|drops?|slips?|lower|sinks?|declines?)\b/, 1,'Lower bond yields can make gold more attractive.'],
    ['Rates', /(?:fed|federal reserve|fomc).{0,35}\b(raises? rates|rate hike|hikes? rates|raises? interest rates|rate increase)\b/, -1,'Higher US rates can make holding gold less attractive.'],
    ['Rates', /(?:fed|federal reserve|fomc).{0,35}\b(cuts? rates|rate cut|lowers? rates|cuts? interest rates|rate reduction)\b/, 1,'Lower US rates can make holding gold more attractive.'],
    ['Inflation', /(?:inflation|cpi|pce|producer prices).{0,35}\b(hotter than expected|above expectations|beats forecasts|higher than expected)\b/, -1,'Hotter inflation can make markets expect higher rates.'],
    ['Inflation', /(?:inflation|cpi|pce|producer prices).{0,35}\b(cooler than expected|below expectations|misses forecasts|lower than expected)\b/, 1,'Cooler inflation can make markets expect lower rates.'],
    ['Jobs', /(?:jobs|payrolls|employment).{0,35}\b(beat expectations|exceed expectations|stronger than expected|above forecast)\b/, -1,'Strong jobs data can make rate cuts less likely.'],
    ['Jobs', /(?:jobs|payrolls|employment).{0,35}\b(miss expectations|below expectations|weaker than expected|below forecast)\b/, 1,'Weak jobs data can make rate cuts more likely.'],
    ['Demand', /central banks?.{0,35}\b(buys?|bought|purchases?|add gold|gold buying)\b/, 1,'Central bank gold buying can add demand for gold.'],
    ['Demand', /central banks?.{0,35}\b(sells?|sold|selling gold|gold sales)\b/, -1,'Central bank gold sales can add supply to the market.'],
    ['Safety', /(?:war|conflict|tensions|fighting).{0,25}\b(escalates?|intensifies?|worsens?|rises?)\b/, 1,'More conflict can make people look for safer assets such as gold.'],
    ['Safety', /(?:war|conflict|tensions|fighting).{0,25}\b(ease|eases|fall|falls|decrease|decreases|de-escalates?)\b/, -1,'Less conflict can reduce demand for gold as a safe place.'],
    ['Growth', /(?:gdp|economic growth|retail sales).{0,30}\b(beat expectations|above expectations|stronger than expected)\b/, -1,'Strong US growth can make rate cuts less likely.'],
    ['Growth', /(?:gdp|economic growth|retail sales).{0,30}\b(miss expectations|below expectations|weaker than expected)\b/, 1,'Weak US growth can make rate cuts more likely.'],
  ];
  for(const [factor,re,side,why] of rules)if(re.test(t))return {factor,side,why};
  return null;
}
function rows(csv) {
  return csv.trim().split(/\r?\n/).slice(1).map(l=>{
    const [date,value]=l.split(',');
    return {date,value:value==='.'?NaN:Number(value)};
  }).filter(x=>/^\d{4}-\d\d-\d\d$/.test(x.date)&&Number.isFinite(x.value));
}
export function summarizeSeries(csv,config) {
  const [id,name,unit,kind]=config, r=rows(csv);
  if(r.length<2)return null;
  const last=r.at(-1), prev=r.at(-2);
  let value=last.value, change=value-prev.value;
  if(kind==='yoy'){
    const old=r.at(-13), prior=r.at(-14);
    if(!old||!prior)return null;
    value=(last.value/old.value-1)*100;
    change=value-(prev.value/prior.value-1)*100;
  } else if(kind==='jobs')value=change;
  else if(kind==='gdp'){
    value=((last.value/prev.value)**4-1)*100;
    const p=r.at(-3); change=p?value-((prev.value/p.value)**4-1)*100:0;
  }
  const weekBase=r.findLast(x=>Date.parse(x.date)<=Date.parse(last.date)-7*86400000);
  return {id,name,unit,kind,value:+value.toFixed(2),change:+change.toFixed(2),date:last.date,
    weekChange:weekBase?+(last.value-weekBase.value).toFixed(3):null,
    dayChange:+(last.value-prev.value).toFixed(3),
    previousDate:prev.date,weekDate:weekBase?.date||null,
    url:'https://fred.stlouisfed.org/series/'+id};
}
export function outlook(items,hours,now=Date.now(),data=[]) {
  const cutoff=now-hours*3600000, unique=new Map(), evidence=[];
  for(const item of items) {
    const time=Date.parse(item.published);
    if(!Number.isFinite(time)||time<cutoff||time>now)continue;
    const result=classify(item.title,item.topic);
    if(!result)continue;
    const key=result.factor+':'+result.side;
    if(unique.has(key))continue;
    unique.set(key,true);
    evidence.push({...item,...result});
  }
  // Only recent market observations can add a vote. Monthly releases are
  // displayed with their dates and need a news comparison to affect the tilt.
  for(const s of data) {
    if(!['DFII10','DGS10','DTWEXBGS'].includes(s.id))continue;
    const age=(now-Date.parse(s.date))/86400000;
    if(age<0||age>(hours===24?1:7))continue;
    const delta=hours===24?s.dayChange:s.weekChange;
    if(delta===null||!Number.isFinite(delta))continue;
    const isDollar=s.id==='DTWEXBGS', factor=isDollar?'Dollar':'Yields';
    const threshold=isDollar?(hours===24?0.2:0.4):(hours===24?0.03:0.05);
    const pct=isDollar?100*delta/(s.value-delta):delta;
    if(Math.abs(pct)<threshold)continue;
    const side=pct>0?-1:1, key=factor+':'+side;
    if(unique.has(key))continue;
    unique.set(key,true);
    const direction=pct>0?'rose':'fell';
    evidence.push({factor,side,title:s.name+' '+direction,source:'FRED',url:s.url,
      published:s.date+'T00:00:00Z',why:isDollar
        ?'A '+(pct>0?'stronger':'weaker')+' dollar can make gold '+(pct>0?'cost more':'cheaper')+' for other currencies.'
        :'A '+(pct>0?'higher':'lower')+' bond yield can make gold '+(pct>0?'less':'more')+' attractive.'});
  }
  const factors=new Map();
  for(const e of evidence)factors.set(e.factor,(factors.get(e.factor)||0)+e.side);
  const score=[...factors.values()].reduce((a,b)=>a+Math.sign(b),0);
  const label=score>=2?'Bullish':score<=-2?'Bearish':evidence.length?'Mixed':'Unclear';
  return {label,score,evidence};
}
async function main() {
  const now=Date.now();
  const feeds=await Promise.all(Object.entries(searches).map(async ([topic,q])=>{
    try {
      const url='https://news.google.com/rss/search?'+new URLSearchParams({q:q+' when:7d',hl:'en-US',gl:'US',ceid:'US:en'});
      return parseRss(await get(url),topic);
    } catch(e){console.log(topic,e.message);return [];}
  }));
  const official=await Promise.all([
    ['Inflation','https://www.bls.gov/feed/cpi.rss'],
    ['Inflation','https://www.bls.gov/feed/ppi.rss'],
    ['Jobs','https://www.bls.gov/feed/empsit.rss'],
    ['Rates','https://www.federalreserve.gov/feeds/press_all.xml']
  ].map(async ([topic,url])=>{
    try{return parseRss(await get(url),topic).map(x=>({...x,source:url.includes('bls.gov')?'US Bureau of Labor Statistics':'Federal Reserve'}));}
    catch(e){console.log(url,e.message);return [];}
  }));
  const seen=new Set(), items=[...feeds,...official].flat().sort((a,b)=>Date.parse(b.published)-Date.parse(a.published)).filter(x=>{
    const key=x.title.toLowerCase().replace(/\W+/g,' ').trim();
    if(seen.has(key))return false;seen.add(key);return true;
  });
  let cached={series:[],seriesChecked:{}};
  try{
    const res=await fetch('https://mohammedthohirep-maker.github.io/gold-wire/bias.json?t='+now,
      {signal:AbortSignal.timeout(6000)});
    if(res.ok)cached=await res.json();
  }catch{}
  const data=[],seriesChecked={};
  for(const config of series){
    const id=config[0], old=cached.series?.find(s=>s.id===id);
    const checked=cached.seriesChecked?.[id]||Date.parse(cached.updated)||0;
    const interval=['DGS10','DFII10','DTWEXBGS'].includes(id)?3*3600000:24*3600000;
    if(old&&checked>0&&now-checked<interval){
      data.push(old);seriesChecked[id]=checked;continue;
    }
    try{
      const url='https://fred.stlouisfed.org/graph/fredgraph.csv?'+new URLSearchParams({id,cosd:new Date(now-730*86400000).toISOString().slice(0,10)});
      const result=summarizeSeries(await get(url),config);
      if(result){data.push(result);seriesChecked[id]=now;}
      else if(old){data.push(old);seriesChecked[id]=checked;}
    }catch(e){
      console.log(id,e.message);
      if(old){data.push(old);seriesChecked[id]=checked;}
    }
    await new Promise(resolve=>setTimeout(resolve,1000));
  }
  await writeFile('site/bias.json',JSON.stringify({updated:new Date(now).toISOString(),
    day:outlook(items,24,now,data),week:outlook(items,168,now,data),series:data,seriesChecked,
    headlines:items.filter(x=>Date.parse(x.published)>=now-168*3600000).slice(0,100),
    feedsAvailable:feeds.filter(x=>x.length).length,feedsTotal:feeds.length}));
}
if(process.argv[1]&&import.meta.url===new URL('file://'+process.argv[1].replace(/\\/g,'/')).href)await main();
