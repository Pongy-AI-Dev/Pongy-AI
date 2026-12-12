const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const PUBLIC_SUPPORT_EMAILS = Object.freeze([
  'support@pongy.ai',
  'pongy.support@gmail.com',
]);
export const SUPPORT_EMAILS = PUBLIC_SUPPORT_EMAILS;

export function developerAccounts(raw = process.env.PONGY_DEVELOPER_EMAILS) {
  const values = String(raw || '')
    .split(/[;,\s]+/)
    .map(value => value.trim().toLowerCase())
    .filter(value => value.length <= 254 && EMAIL_RE.test(value));
  return Object.freeze([...new Set(values)].slice(0, 20));
}

export function isDeveloper(user, allowlist = developerAccounts()) {
  return !!user
    && Number(user.email_verified) === 1
    && Array.isArray(allowlist)
    && allowlist.includes(String(user.email || '').trim().toLowerCase());
}

export function creatorContext(user, allowlist = developerAccounts()) {
  return {
    creator: 'Pongy AI Dev',
    developer: 'Pongy AI Dev',
    country: 'Россия',
    releaseYear: 2026,
    currentUserIsDeveloper: isDeveloper(user, allowlist),
  };
}
