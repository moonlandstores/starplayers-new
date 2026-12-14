// Virtual practice-coin house edge; transparent and independent of the dice engine.
export const HOUSE_EDGE=0.10;
export function practicePot(entry,seats,edge=HOUSE_EDGE){
  if(!Number.isSafeInteger(entry)||entry<0||!Number.isSafeInteger(seats)||seats<2||seats>4||edge<0||edge>=1)throw Error('Invalid practice pool');
  const gross=entry*seats;
  const fee=Math.round(gross*edge);
  return {gross,fee,prize:gross-fee};
}
