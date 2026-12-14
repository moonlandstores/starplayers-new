// UI accepts synthetic digits; backend still requires the test-only namespace.
export function makeTestReference(value){
  return typeof value==='string' && /^[0-9]{12}$/.test(value) ? `TEST-${value}` : null;
}
