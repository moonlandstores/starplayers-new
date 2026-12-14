import {useEffect,useRef} from 'react';
import {api} from './practice';
// One explicitly selected amount at a time; no logging on page load.
export function useDepositAttempt(){
  const current=useRef(null),timer=useRef(null),pending=useRef(null),queue=useRef(Promise.resolve()),mounted=useRef(true);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;clearTimeout(timer.current);pending.current=null;};},[]);
  function record(value){
    clearTimeout(timer.current);pending.current=null;
    const amount=Number(value);
    if(!Number.isSafeInteger(amount)||amount<200||amount>100000)return Promise.resolve(null);
    if(!current.current)current.current={id:crypto.randomUUID(),amount:null,promise:null};
    const c=current.current;
    if(c.amount===amount&&c.promise)return c.promise;
    c.amount=amount;
    const task=queue.current.catch(()=>{}).then(()=>mounted.current?api('/deposit-attempt',{amount,attemptId:c.id}):null).then(r=>r?.state==='awaiting_utr'?r.attemptId:null).catch(()=>{if(current.current===c&&c.amount===amount){c.amount=null;c.promise=null;}return null;});
    c.promise=task;queue.current=task;
    return task;
  }
  function change(value){clearTimeout(timer.current);pending.current=value;timer.current=setTimeout(()=>{record(value);},400);}
  function flush(){if(pending.current!==null)return record(pending.current);}
  function reset(){clearTimeout(timer.current);pending.current=null;current.current=null;}
  return {record,change,flush,reset};
}
