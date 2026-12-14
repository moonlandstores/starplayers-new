import {test} from 'node:test';import assert from 'node:assert/strict';
import {loadPlayer,syncGrants,readPractice,writePractice,flushGameWallet,refreshGameWallet,clearPlayer} from '../src/practice.js';
import {setWalletBalance,getWalletBalance} from '../src/games/Saanp-Seedhi/snakeWallet.js';
test('local browser cache, sequential changes, refresh and ignored grant balance',async()=>{
 const storage=new Map();globalThis.localStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)};globalThis.window=new EventTarget();let server=1000;globalThis.fetch=async(url,opts)=>{if(url.endsWith('/change'))server=Math.round((server+JSON.parse(opts.body).delta)*100)/100;return {ok:true,json:async()=>({coins:server})};};
 loadPlayer({_id:'a',username:'a'});await syncGrants({id:'a',localMatka:true,topups:500,bonus:150});assert.equal(readPractice(),1000);writePractice(900);setWalletBalance(880.5);assert.equal(getWalletBalance(),880.5);await flushGameWallet();assert.equal(server,880.5);server+=90;await refreshGameWallet();assert.equal(readPractice(),970.5);await syncGrants({id:'a',localMatka:true,topups:1000,bonus:300});assert.equal(readPractice(),970.5);clearPlayer();assert.equal(readPractice(),0);
});

test('hosted VOLT 37 responses never overwrite the legacy shared balance',async()=>{
 const {roulettePracticeRequest}=await import('../src/practice.js');
 const storage=new Map();globalThis.localStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)};globalThis.window=new EventTarget();globalThis.fetch=async(url)=>({ok:true,json:async()=>url.endsWith('/roulette/state')?{balance:1000,walletScope:'isolated'}:url.endsWith('/roulette/select')?{balance:975,walletScope:'isolated'}:{coins:250}});
 loadPlayer({_id:'b',username:'b'});await syncGrants({id:'b',sharedGameWallet:true});assert.equal(readPractice(),250);assert.equal((await roulettePracticeRequest('/roulette/state')).balance,1000);assert.equal(readPractice(),250);assert.equal((await roulettePracticeRequest('/roulette/select',{action:'add'})).balance,975);assert.equal(readPractice(),250);clearPlayer();
});
