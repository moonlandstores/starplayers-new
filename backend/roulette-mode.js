'use strict';
// An explicit switch for hosted, non-redeemable roulette only. Never enable with cash.
function rouletteMode({localOrigin=false,secure=false,cashEnabled=false,env=process.env}={}){
 if(cashEnabled||env.CASH_WALLET_ENABLED==='true')return 'disabled';
 if(localOrigin&&env.LOCAL_PRACTICE==='true')return 'local';
 if(secure&&env.NODE_ENV==='production'&&env.LOCAL_PRACTICE==='false'&&env.CASH_WALLET_ENABLED==='false'&&env.HOSTED_PRACTICE_ROULETTE==='true')return 'hosted';
 return 'disabled';
}
module.exports={rouletteMode};
