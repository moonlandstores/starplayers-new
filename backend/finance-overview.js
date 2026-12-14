'use strict';
// Read-only reconciliation of recorded approvals; no settlement or wallet writes.
const DAY_ZONE='Asia/Kolkata';
const dateFormat=new Intl.DateTimeFormat('en-CA',{timeZone:DAY_ZONE,year:'numeric',month:'2-digit',day:'2-digit'});
const day=t=>Number.isFinite(t)&&t>0?dateFormat.format(new Date(t)):'Unknown date';
const amount=v=>Number.isFinite(v)&&v>0&&Number.isSafeInteger(Math.round(v*100))?Math.round(v*100):0;
async function all(store,collection){let cursor=null,out=[];const seen=new Set();do{const p=await store.page(collection,cursor);out.push(...p.rows);cursor=p.next;if(cursor){if(seen.has(cursor)||seen.size>=999)throw Object.assign(Error('Report exceeds safe scan limit; totals not available.'),{status:503});seen.add(cursor);}}while(cursor);return out;}
async function overview(store){
 const collections=['players','cashDeposits','testDeposits','cashWithdrawals','testWithdrawals','cashWithdrawalBanks','reviewWithdrawalBanks','rewardReceipts','rewardCoupons','localBonusEntries','practiceEvents','adminAudit'];
 const [players,cd,td,cw,tw,cb,tb,rewards,coupons,bulk,events,audit]=await Promise.all(collections.map(c=>all(store,c)));
 const names=new Map(players.map(p=>[p.id||p.docId,p.name||p.id]));const name=id=>id==='ENV_SUPERADMIN'?'Super Admin':names.get(id)||id||'Not recorded';
 const couponMap=new Map(coupons.map(c=>[c.code||c.id,c]));const deposits=[],withdrawals=[],bonuses=[],adjustments=[];
 const person=(id)=>({playerId:id||null,playerName:name(id)});
 const staff=id=>({actor:id||null,actorName:name(id)});
 for(const [rows,source] of [[cd,'cash'],[td,'practice']])for(const d of rows){if(d.state!=='approved'||!amount(d.amount))continue;const id=d.id||d.docId;const kind=source==='practice'&&id?.startsWith('TEST-')?'sample':source;deposits.push({id,kind,amountPaise:amount(d.amount),at:d.reviewedAt||null,submittedAt:d.at||null,...person(d.playerId),...staff(d.reviewedBy),reference:d.utr||d.reference||null,destination:[d.holder,d.alias].filter(Boolean).join(' · ')||'Not recorded'});}
 for(const [rows,banks,source] of [[cw,cb,'cash'],[tw,tb,'practice']]){const bankMap=new Map(banks.map(b=>[b.docId,b]));for(const w of rows){if(w.state!=='approved'||!amount(w.amount))continue;const id=w.id||w.docId,b=bankMap.get(id);const last4=String(b?.accountNumber||w.last4||'').slice(-4);const destination=[b?.accountHolder,last4?'•••• '+last4:null,b?.ifsc].filter(Boolean).join(' · ')||'Not recorded';withdrawals.push({id,kind:source==='practice'&&!w.debitedAtSubmit&&!w.debitOnApproval?'sample':source,amountPaise:amount(w.amount),at:w.reviewedAt||null,...person(w.playerId),...staff(w.reviewedBy),destination,reference:w.reference||null});}}
 function bonus(id,r,type,actor,kind='practice',value=amount(r.amount)){if(value>0)bonuses.push({id,type,kind,amountPaise:value,at:r.at||null,...person(r.playerId),...staff(actor),reference:r.reference||null,destination:r.playerId?'Player wallet · '+r.playerId:'Recipient not recorded'});}
 for(const r of rewards){const type=r.type;if(!['admin_bonus','coupon_reward'].includes(type))continue;const code=type==='coupon_reward'&&r.reference?.startsWith('coupon_')?r.reference.slice(7).split('_')[0]:null;bonus('reward:'+r.docId,r,type,code?couponMap.get(code)?.actor:r.actor==='coupon'?null:r.actor);}
 for(const r of bulk)bonus('bulk:'+r.docId,r,'bulk_bonus',r.actor);
 const depositMap=new Map(td.map(r=>[r.id||r.docId,r]));
 for(const r of events){if(!['invitee_bonus','referrer_bonus'].includes(r.type))continue;const key=r.docId.replace(/_(new|ref)$/,'');bonus('event:'+r.docId,r,r.type,depositMap.get(key)?.reviewedBy);}
 // Cash referral approval records preserve the per-recipient amount but older records do not preserve the sponsor ID.
 for(const r of cd){if(r.state!=='approved'||!Number.isSafeInteger(r.bonusPaise)||r.bonusPaise<=0)continue;const x={at:r.reviewedAt,reference:r.id||r.docId};bonus('cash-ref-new:'+r.docId,{...x,playerId:r.playerId},'invitee_bonus',r.reviewedBy,'cash_bonus',r.bonusPaise);bonus('cash-ref-sponsor:'+r.docId,{...x,playerId:r.bonusReferrerId||null},'referrer_bonus',r.reviewedBy,'cash_bonus',r.bonusPaise);}
 for(const r of audit){if(!['local_free_coins_adjusted','admin_practice_balance_adjusted','test_credit_adjustment'].includes(r.action))continue;const delta=r.delta??r.amount;if(!Number.isFinite(delta)||!amount(Math.abs(delta)))continue;adjustments.push({id:r.docId,kind:'practice',type:r.action,amountPaise:Math.sign(delta)*amount(Math.abs(delta)),at:r.at||null,...person(r.target),...staff(r.actor),destination:'Player wallet · '+(r.target||'Unknown'),reference:null,reason:r.reason||null});}
 const totals={cashDeposits:0,practiceDeposits:0,sampleDeposits:0,cashWithdrawals:0,practiceWithdrawals:0,sampleWithdrawals:0,practiceBonuses:0,cashBonuses:0,manualAdded:0,manualRemoved:0};
 const daily=new Map();const add=(r,k,v=r.amountPaise)=>{totals[k]+=v;const d=day(r.at);if(!daily.has(d))daily.set(d,Object.fromEntries(Object.keys(totals).map(k=>[k,0])));daily.get(d)[k]+=v;};
 for(const r of deposits)add(r,r.kind+'Deposits');for(const r of withdrawals)add(r,r.kind+'Withdrawals');for(const r of bonuses)add(r,r.kind==='cash_bonus'?'cashBonuses':'practiceBonuses');for(const r of adjustments)add(r,r.amountPaise>0?'manualAdded':'manualRemoved',Math.abs(r.amountPaise));
 const sort=rows=>rows.sort((a,b)=>(b.at||0)-(a.at||0)||String(a.id).localeCompare(String(b.id)));
 return {asOf:Date.now(),timeZone:DAY_ZONE,totals,daily:[...daily].map(([date,v])=>({date,...v})).sort((a,b)=>a.date==='Unknown date'?1:b.date==='Unknown date'?-1:b.date.localeCompare(a.date)),deposits:sort(deposits),withdrawals:sort(withdrawals),bonuses:sort(bonuses),adjustments:sort(adjustments)};
}
function routes({app,store,staffAuth,adm,superOnly,wrap,rate}){app.get('/api/admin/finance-overview',staffAuth,adm,superOnly,rate(8,60000),wrap(async(req,res)=>{res.set('Cache-Control','no-store');res.json(await overview(store));}));}
module.exports={overview,routes};
