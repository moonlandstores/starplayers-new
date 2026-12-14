// Called directly by a payment button so mobile browsers see the user gesture.
export function launchUpiApp(key, payment, rupees, setMessage) {
  const pa = String(payment?.alias || '').trim();
  if (!pa) return setMessage('UPI ID not configured by admin.');
  const google = key === 'gpay' || key === 'google-pay-test';
  const name = google ? 'Google Pay' : 'PhonePe';
  const params = new URLSearchParams({pa, pn:payment.holder || 'StarPlayers', am:Number(rupees).toFixed(2), cu:'INR'});
  const android = /Android/i.test(navigator.userAgent);
  const ios = /iPhone|iPod|iPad/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (!android && !ios) return setMessage('Mobile par ' + name + ' kholein aur QR scan karein ya UPI ID use karein.');
  const pkg = google ? 'com.google.android.apps.nbu.paisa.user' : 'com.phonepe.app';
  const link = android ? 'intent://pay?' + params + '#Intent;scheme=upi;package=' + pkg + ';end'
    : (google ? 'tez' : 'phonepe') + '://upi/pay?' + params;
  setMessage(name + ' khol rahe hain. App na khule toh QR ya UPI ID use karein.');
  window.location.assign(link);
}
