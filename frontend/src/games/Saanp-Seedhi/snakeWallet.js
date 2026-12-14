import {readPractice,writePractice,api} from '../../practice.js';
export function getWalletBalance(fallback=0){return localStorage.getItem('user')?readPractice():fallback;}
export function setWalletBalance(nextAmount){const value=Math.max(0,Math.round((Number(nextAmount)||0)*100)/100);writePractice(value,'snake');return readPractice();}
export async function adjustWalletBalance({delta}){return setWalletBalance(getWalletBalance(0)+delta);}

// Paid seats use the authenticated server wallet. Keep paise until display.
export async function readBoardCashPaise(){
  const {cashPaise}=await api("/cash/state");
  if(!Number.isSafeInteger(cashPaise)||cashPaise<0)throw Error("Invalid wallet balance");
  return cashPaise;
}
