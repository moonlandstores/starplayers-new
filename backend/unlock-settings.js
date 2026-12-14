'use strict';
const valid=(n,min=0)=>Number.isSafeInteger(n)&&n>=min&&n<=100000;
function unlockSettings(saved={}){
 saved=saved||{};const legacy=valid(saved.reward)?saved.reward:150;
 return {minimum:valid(saved.minimum,200)?saved.minimum:200,referrerReward:valid(saved.referrerReward)?saved.referrerReward:legacy,inviteeReward:valid(saved.inviteeReward)?saved.inviteeReward:legacy,referrals:saved.referrals!==false};
}
module.exports={unlockSettings,valid};
