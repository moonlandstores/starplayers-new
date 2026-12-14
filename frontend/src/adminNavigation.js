export const ADMIN_ROOT = "/control-vault-2df604624a";
export const adminPaths = Object.freeze({"bulk": "campaign-r7", "performance": "metrics-f4", "manual": "review-a8", "withdrawals": "requests-w6", "banners": "media-b2", "support": "support-inbox", "deposit attempts": "attempts-d4", "deposits": "reference-t9", "rewards": "rewards-d8", "players": "directory-p3", "events": "ledger-e5", "audit": "audit-log-h7", "games": "catalog-g4", "settings": "config-s8", "payment": "alias-u2", "test reset": "sandbox-x6"});
export const adminPage = section => ADMIN_ROOT + "/" + adminPaths[section];
export const adminGamePage = game => adminPage("games") + "/" + game;
