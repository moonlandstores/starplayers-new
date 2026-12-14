import React,{useEffect,useRef} from 'react';
import {api,flushGameWallet,refreshGameWallet} from '../../practice.js';
import {mountChicken} from './chicken-scene.js';
import './chicken.css';
export default function ChickenRoad({onExit}){const root=useRef(null),exit=useRef(onExit);exit.current=onExit;useEffect(()=>mountChicken(root.current,{api:async(p,b)=>{await flushGameWallet();const r=await api(p,b);if(b)await refreshGameWallet().catch(()=>{});return r;},onExit:()=>exit.current()}),[]);return <div ref={root}/>;}
