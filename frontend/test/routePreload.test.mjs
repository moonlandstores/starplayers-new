import test from 'node:test';
import assert from 'node:assert/strict';
import {createRouteLoader,scheduleRoutePreloads} from '../src/routePreload.mjs';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function fakeEnv(connection={}) {
  let seq=0;const timers=new Map();
  return {navigator:{connection},document:{hidden:false},timers,
    setTimeout(fn){timers.set(++seq,fn);return seq;},clearTimeout(id){timers.delete(id);},
    step(){const next=timers.entries().next();if(!next.done){const [id,fn]=next.value;timers.delete(id);fn();}}
  };
}
test('prefetch and route share one promise and one import',async()=>{
  let calls=0;const load=createRouteLoader({ludo:async()=>{calls++;return {default:'game'};}});
  const a=load('ludo'),b=load('ludo');assert.equal(a,b);assert.deepEqual(await a,{default:'game'});assert.equal(calls,1);assert.equal(load('ludo'),a);
});
test('failed preload allows a fresh attempt',async()=>{
  let calls=0;const load=createRouteLoader({ludo:async()=>{if(++calls===1)throw Error('offline');return 'ok';}});
  await assert.rejects(load('ludo'));assert.equal(await load('ludo'),'ok');await assert.rejects(load('missing'));
});
test('idle queue loads sequentially and cancels pending work',async()=>{
  const env=fakeEnv(),calls=[];let complete;
  const stop=scheduleRoutePreloads(['a','b','c'],key=>{calls.push(key);return new Promise(r=>complete=r);},env);
  env.step();await tick();assert.deepEqual(calls,['a']);assert.equal(env.timers.size,0);
  complete();await tick();env.step();await tick();assert.deepEqual(calls,['a','b']);stop();complete();await tick();assert.equal(env.timers.size,0);
});
test('no background imports on data saver, slow or hidden connection',async()=>{
  const env=fakeEnv({saveData:true});let calls=0;const stop=scheduleRoutePreloads(['a'],()=>{calls++;},env);
  env.step();await tick();assert.equal(calls,0);env.navigator.connection.saveData=false;env.navigator.connection.effectiveType='3g';env.step();await tick();assert.equal(calls,0);env.navigator.connection.effectiveType='4g';env.document.hidden=true;env.step();await tick();assert.equal(calls,0);env.document.hidden=false;env.step();await tick();assert.equal(calls,1);stop();
});
