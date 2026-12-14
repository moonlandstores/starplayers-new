'use strict';
const escapeHtml = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function accountEmail({id,token,kind}, origin) {
  if (!['setup','reset'].includes(kind)) throw new Error('Invalid account email type');
  const base = new URL(origin);
  if (!['https:','http:'].includes(base.protocol) || base.username || base.password || base.pathname !== '/' || base.search || base.hash) throw new Error('APP_ORIGIN must be a website origin');
  const url = `${base.origin}/reset#token=${encodeURIComponent(token)}&id=${encodeURIComponent(id)}`;
  const logo = `${base.origin}/images/logo.png`;
  const setup = kind === 'setup';
  const subject = setup ? 'StarPlayers — activate your account' : 'StarPlayers — reset your password';
  const title = setup ? 'Welcome to StarPlayers!' : 'Reset your password';
  const action = setup ? 'Set your password' : 'Reset your password';
  const intro = setup ? 'Create your password to activate your account.' : 'Use the secure link below to create a new password.';
  const text = `${title}\nYour User ID: ${id}\n${intro}\n${url}\nThis one-time link expires in 30 minutes. Do not share it. If you did not request this email, ignore it.`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#0e1320;color:#f4f4f5;font-family:Arial,sans-serif"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#0e1320"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:540px;background:#182130;border:1px solid #66532c;border-radius:16px"><tr><td align="center" style="padding:28px 24px 16px"><img src="${escapeHtml(logo)}" width="130" alt="StarPlayers" style="display:block;max-width:100%;height:auto;border:0"><p style="color:#eac674;font-size:20px;font-weight:bold;letter-spacing:2px;margin:12px 0">STARPLAYERS</p></td></tr><tr><td style="padding:16px 24px 28px"><h1 style="font-size:24px;color:#ffffff;margin:0 0 16px">${title}</h1><p style="font-size:15px;line-height:1.6;color:#e6e8ed">${intro}</p><p style="background:#101827;padding:16px;border-radius:8px;color:#eac674;font-size:16px">User ID: <strong>${escapeHtml(id)}</strong></p><table role="presentation" cellspacing="0" cellpadding="0"><tr><td bgcolor="#eac674" style="border-radius:8px"><a href="${escapeHtml(url)}" style="display:inline-block;padding:15px 22px;color:#111827;text-decoration:none;font-weight:bold">${action}</a></td></tr></table><p style="font-size:13px;line-height:1.6;color:#c3cad5">This one-time link expires in 30 minutes. Do not share it. If you did not request this email, ignore it.</p><p style="font-size:12px;line-height:1.5;color:#c3cad5;overflow-wrap:anywhere;word-break:break-all">If the button does not work, copy this link:<br>${escapeHtml(url)}</p></td></tr><tr><td align="center" style="border-top:1px solid #66532c;padding:18px;color:#b9c0cc;font-size:12px">StarPlayers · Account Security</td></tr></table></td></tr></table></body></html>`;
  return {subject,text,html};
}
module.exports = {accountEmail};
