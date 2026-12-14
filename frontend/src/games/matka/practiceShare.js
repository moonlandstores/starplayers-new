// Share only a practice draft; never account, wallet, or settlement data.
const patterns={OPEN:/^\d$/,CLOSE:/^\d$/,JODI:/^\d{2}$/,OPEN_PANNA:/^\d{3}$/,CLOSE_PANNA:/^\d{3}$/};
const markets=new Set(['kalyan','mumbai']);
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export function cleanDraft(rows){
  if(!Array.isArray(rows)||!rows.length||rows.length>20)return null;
  const seen=new Set(),out=[];
  for(const p of rows){
    if(!p||!Object.hasOwn(patterns,p.type)||typeof p.number!=='string'||!patterns[p.type].test(p.number)||!Number.isInteger(p.selectionCoins)||p.selectionCoins<1||p.selectionCoins>10000)return null;
    const key=p.type+':'+p.number;if(seen.has(key))return null;seen.add(key);
    out.push({type:p.type,number:p.number,selectionCoins:p.selectionCoins});
  }
  return out;
}
export function latestDraft(rows){
  if(!rows?.length)return null;
  const last=rows[rows.length-1];
  if(last.submissionId)return cleanDraft(rows.filter(p=>p.submissionId===last.submissionId));
  return cleanDraft([last]);
}
export function makePracticeLink(origin,round){
  const rows=latestDraft(round?.predictions);
  if(!rows||!markets.has(round.market)||!uuid.test(round.id))return null;
  const u=new URL('/matka/'+round.market,origin);
  u.searchParams.set('practiceMarket',round.market);
  u.searchParams.set('draft',JSON.stringify({v:1,round:round.id,rows}));
  return u.href;
}
export function parsePracticeLink(search,market){
  const p=new URLSearchParams(search),raw=p.get('draft');
  if(!raw||raw.length>4000||!markets.has(market)||p.get('practiceMarket')!==market)return null;
  try{const v=JSON.parse(raw),rows=cleanDraft(v.rows);return v.v===1&&uuid.test(v.round)&&rows?{round:v.round,rows}:null;}catch{return null;}
}
export function practiceRedirect(search){
  const p=new URLSearchParams(search),market=p.get('practiceMarket');
  if(!parsePracticeLink(search,market))return null;
  return '/matka/'+market+'?'+new URLSearchParams({practiceMarket:market,draft:p.get('draft')});
}
