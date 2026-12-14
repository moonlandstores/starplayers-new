'use strict';
const crypto=require('node:crypto');
const hash=v=>crypto.createHash('sha256').update(v).digest('hex');
const validToken=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v);
const eligible=u=>!!u?.password&&!u.suspended&&!u.archived&&u.staffRole==='admin';
function createStaffSessions({store,now=Date.now,lifetime=8*60*60*1000}){
 const sessions=new Map();
 function issue(u){
  if(!eligible(u))throw Object.assign(Error('Admin access required'),{status:403});
  const time=now();for(const [k,v] of sessions)if(v.expires<=time)sessions.delete(k);
  if(sessions.size>=1000)throw Object.assign(Error('Too many admin sessions'),{status:503});
  const token=crypto.randomBytes(32).toString('base64url');sessions.set(hash(token),{id:u.id,version:u.version,expires:time+lifetime});return token;
 }
 async function resolve(token){
  if(!validToken(token))return null;
  const k=hash(token),s=sessions.get(k);
  if(!s||s.expires<=now()){sessions.delete(k);return null;}
  const u=await store.get('players/'+s.id);
  if(!eligible(u)||u.version!==s.version){sessions.delete(k);return null;}
  return u;
 }
 function revoke(token){if(validToken(token))sessions.delete(hash(token));}
 return {issue,resolve,revoke,lifetime};
}
module.exports={createStaffSessions};
