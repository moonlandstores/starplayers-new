'use strict';
const fail=(status,message)=>Object.assign(Error(message),{status});
const path=id=>'boardFriends/'+id;
async function addFriend(store,id,target){if(!/^\d{7}$/.test(target)||target===id)throw fail(400,'Enter another player’s 7-digit ID.');return store.tx(async t=>{const u=await t.get('players/'+target),list=await t.get(path(id));if(!u?.password||u.suspended||u.archived)throw fail(404,'Player unavailable.');const ids=[...new Set([...(list?.ids||[]),target])];if(ids.length>100)throw fail(400,'Friend list full.');t.set(path(id),{ids});return ids;});}
async function friendIds(store,id){return (await store.get(path(id)))?.ids||[];}
module.exports={addFriend,friendIds};
