'use strict';
const {randomUUID} = require('node:crypto');
const {FieldPath} = require('firebase-admin/firestore');

function adminStorage(db) {
  const control = db.doc('_starplayersControl/reset');
  const initial = control.get().then(s => s.data()?.generation || '');
  const busy = () => Object.assign(Error('Database reset in progress. Restart the service after completion.'), {status:503});
  async function guard(t) {
    await guardData((await t.get(control)).data());
  }
  async function guardData(saved) {
    saved ||= {};
    if (saved.running || (saved.generation || '') !== await initial) throw busy();
  }
  async function page(collection, cursor, field, value) {
    let q = db.collection(collection);
    if (field) q = q.where(field,'==',value);
    q = q.orderBy(FieldPath.documentId());
    if (cursor) q = q.startAfter(cursor);
    const docs = (await q.limit(101).get()).docs;
    return {rows:docs.slice(0,100).map(d=>({...d.data(),docId:d.id})), next:docs.length>100?docs[99].id:null};
  }
  async function factoryReset() {
    // The marker is outside application data. Failed workers can retry after their lease.
    const job = randomUUID();
    const lease = 120000;
    await db.runTransaction(async t=>{
      const saved=(await t.get(control)).data() || {};
      if (saved.running && saved.until>Date.now()) throw busy();
      if (!saved.running && (saved.generation||'')!==await initial) throw busy();
      t.set(control,{running:true,job,until:Date.now()+lease,generation:saved.generation||''});
    });
    async function update(finish) {
      await db.runTransaction(async t=>{
        const saved=(await t.get(control)).data();
        if (saved?.job!==job) throw busy();
        t.set(control,finish?{running:false,generation:job}:{...saved,until:Date.now()+lease});
      });
    }
    let lost=false;
    const timer=setInterval(()=>update(false).catch(()=>{lost=true;}),30000);
    try {
      for(const ref of await db.listCollections()){
        if(lost) throw busy();
        if(ref.id!==control.parent.id) await db.recursiveDelete(ref);
      }
      if(lost) throw busy();
      await update(true);
    } finally {clearInterval(timer);}
  }
  return {guard,guardData,page,factoryReset};
}
module.exports={adminStorage};
