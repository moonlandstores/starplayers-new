import {useEffect,useState} from 'react';
import {api} from './practice';
export function usePracticeFee(game,count){
 const [config,setConfig]=useState(null),[error,setError]=useState('');
 useEffect(()=>{let live=true;async function load(){try{const c=await api('/game-fees');if(live){setConfig(c);setError('');}}catch(e){if(live)setError(e.message);}}load();const timer=setInterval(load,15000);return()=>{live=false;clearInterval(timer);};},[]);
 const rate=config?.rates?.[game]?.[count];
 async function fresh(){const c=await api('/game-fees');setConfig(c);return c.rates[game][count];}
 return {rate,error,fresh};
}