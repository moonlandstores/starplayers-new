const inr=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',minimumFractionDigits:2,maximumFractionDigits:2});
export const rupees=value=>inr.format(Number.isFinite(Number(value))?Number(value):0);
export const paise=value=>rupees(Number(value)/100);
export const virtualRupees=value=>rupees(value);
