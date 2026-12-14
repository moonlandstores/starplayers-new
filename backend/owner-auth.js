'use strict';
const crypto=require('node:crypto');
const OWNER_ID='ENV_SUPERADMIN';
const isPin=value=>typeof value==='string'&&/^[0-9]{12}$/.test(value);
const digest=value=>crypto.createHash('sha256').update(value).digest();
const ownerPrincipal=()=>({id:OWNER_ID,envSuperAdmin:true});
const isOwner=player=>player?.id===OWNER_ID&&player.envSuperAdmin===true;
function createOwnerAuth(pin,{now=Date.now}={}){
 if(pin!==''&&!isPin(pin))throw Error('SUPERADMIN_PASSWORD must contain exactly 12 digits.');
 const expected=pin?digest(pin):null,sessions=new Map();
 const lifetime=8*60*60*1000; let failures=0,lockedUntil=0;
 function verify(value){return !!expected&&isPin(value)&&crypto.timingSafeEqual(digest(value),expected);}
 function login(value){const time=now();if(!expected)throw Object.assign(Error('Set SUPERADMIN_PASSWORD in backend .env and restart.'),{status:503});if(time<lockedUntil)throw Object.assign(Error('Too many attempts. Try again in 15 minutes.'),{status:429});if(!verify(value)){if(++failures>=5){lockedUntil=time+900000;failures=0;}throw Object.assign(Error('Incorrect 12-digit password.'),{status:401});}failures=0;for(const [key,expires] of sessions)if(expires<=time)sessions.delete(key);if(sessions.size>=1000)throw Object.assign(Error('Too many admin sessions. Restart the local server.'),{status:503});const token=crypto.randomBytes(32).toString('base64url');sessions.set(digest(token).toString('hex'),time+lifetime);return token;}
 function valid(token){if(typeof token!=='string'||! /^[A-Za-z0-9_-]{43}$/.test(token))return false;const key=digest(token).toString('hex'),expires=sessions.get(key);if(!expires||expires<=now()){sessions.delete(key);return false;}return true;}
 function logout(token){if(typeof token==='string')sessions.delete(digest(token).toString('hex'));}
 return {verify,login,valid,logout,lifetime};
}
module.exports={createOwnerAuth,isPin,isOwner,ownerPrincipal};
