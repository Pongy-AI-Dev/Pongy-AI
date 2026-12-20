import crypto from 'node:crypto';

const EXPIRY = new Map([
  ['1h', 60 * 60 * 1000],
  ['24h', 24 * 60 * 60 * 1000],
  ['7d', 7 * 24 * 60 * 60 * 1000],
  ['30d', 30 * 24 * 60 * 60 * 1000],
]);
const fail = (message, status = 400, code = 'CHAT_SHARE_INVALID') =>
  Object.assign(new Error(message), { status, code, publicMessage: true });

function cleanMessages(messages) {
  if (!Array.isArray(messages) || messages.length < 1 || messages.length > 100) {
    throw fail('Выберите от 1 до 100 текстовых сообщений для публикации.');
  }
  let total = 0;
  return messages.map((message) => {
    if (!message || !['user', 'assistant'].includes(message.role) ||
        typeof message.text !== 'string' || !message.text.trim() ||
        message.text.length > 20000) {
      throw fail('В публикацию можно включить только обычные текстовые сообщения.');
    }
    total += Buffer.byteLength(message.text, 'utf8');
    if (total > 200000) throw fail('Объём опубликованного текста превышает 200 КБ.');
    return {
      role: message.role,
      text: message.text,
      ...(Number.isSafeInteger(message.createdAt) && message.createdAt > 0
        ? { createdAt: message.createdAt } : {}),
    };
  });
}

export function createChatSharing(db, now = Date.now) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS chat_shares(
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      chat_id TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      payload TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      revoked_at INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_chat_shares_owner
      ON chat_shares(user_id, chat_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_chat_shares_expiry
      ON chat_shares(expires_at, revoked_at);
  `);

  const insert = db.prepare(`
    INSERT INTO chat_shares(id,user_id,chat_id,token_hash,title,payload,created_at,expires_at)
    VALUES(?,?,?,?,?,?,?,?)
  `);
  const selectOwned = db.prepare(`
    SELECT id,chat_id,title,created_at,expires_at,revoked_at
    FROM chat_shares WHERE user_id=? AND chat_id=? ORDER BY created_at DESC LIMIT 50
  `);
  const revoke = db.prepare(`
    UPDATE chat_shares SET revoked_at=? WHERE id=? AND user_id=? AND chat_id=? AND revoked_at=0
  `);
  const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

  function create(userId, chatId, title, messages, expiry = '7d') {
    const duration = EXPIRY.get(expiry);
    if (!duration) throw fail('Выберите срок действия: 1 час, 24 часа, 7 или 30 дней.');
    if (typeof chatId !== 'string' || !/^[\w-]{1,64}$/.test(chatId)) throw fail('Некорректный ID чата.');
    const safeTitle = String(title || 'Чат Pongy AI').replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 200) || 'Чат Pongy AI';
    const safeMessages = cleanMessages(messages);
    const token = crypto.randomBytes(32).toString('base64url');
    const id = crypto.randomUUID();
    const createdAt = now();
    const expiresAt = createdAt + duration;
    insert.run(id, userId, chatId, hashToken(token), safeTitle, JSON.stringify(safeMessages), createdAt, expiresAt);
    return { id, token, title: safeTitle, createdAt, expiresAt };
  }

  function list(userId, chatId) {
    prune();
    const stamp = now();
    return selectOwned.all(userId, chatId)
      .filter((row) => row.revoked_at === 0 && row.expires_at > stamp)
      .map((row) => ({
        id: row.id,
        chatId: row.chat_id,
        title: row.title,
        createdAt: row.created_at,
        expiresAt: row.expires_at,
      }));
  }

  function remove(userId, chatId, id) {
    return revoke.run(now(), id, userId, chatId).changes === 1;
  }

  function read(token) {
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
    const row = db.prepare(`
      SELECT title,payload,created_at,expires_at
      FROM chat_shares
      WHERE token_hash=? AND revoked_at=0 AND expires_at>?
    `).get(hashToken(token), now());
    if (!row) return null;
    let messages;
    try { messages = JSON.parse(row.payload); } catch { return null; }
    if (!Array.isArray(messages) || messages.length > 100) return null;
    return {
      title: row.title,
      messages,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
    };
  }

  function prune() {
    return db.prepare('DELETE FROM chat_shares WHERE expires_at<=? OR revoked_at>0').run(now()).changes;
  }

  return { create, list, remove, read, prune };
}

export function renderSharedChatHtml(shared) {
  const escape = (value) => String(value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
  const date = (value) => {
    try { return new Date(value).toLocaleString('ru-RU'); } catch { return ''; }
  };
  const rows = shared.messages.map((message) => {
    const role = message.role === 'user' ? 'Пользователь' : 'Pongy AI';
    const kind = message.role === 'user' ? 'user' : 'assistant';
    return '<article class="message '+kind+'"><div class="role">'+role+'</div><p>'+escape(message.text)+'</p></article>';
  }).join('');
  return '<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
    +'<meta name="robots" content="noindex,nofollow,noarchive"><title>'+escape(shared.title)+' · Pongy AI</title>'
    +'<style>:root{color-scheme:light dark}*{box-sizing:border-box}body{margin:0;padding:32px 16px;background:#f4f5fa;color:#242633;font:15px/1.65 system-ui,-apple-system,Segoe UI,sans-serif}.wrap{max-width:820px;margin:auto}.brand{font-weight:750;color:#5950d8;margin-bottom:22px}.card{background:#fff;border:1px solid #e4e6f0;border-radius:20px;padding:26px;box-shadow:0 12px 40px #27294a0d}h1{font-size:25px;line-height:1.3;margin:0 0 8px;overflow-wrap:anywhere}.meta{color:#74788a;font-size:12px;margin-bottom:24px}.message{padding:16px 18px;border-radius:14px;margin:12px 0;background:#f4f5fa;overflow-wrap:anywhere}.message.user{background:#eeeaff}.role{font-size:12px;font-weight:700;color:#645bd5;margin-bottom:6px}.message p{margin:0;white-space:pre-wrap}.foot{color:#777b8c;font-size:12px;margin-top:18px}@media(prefers-color-scheme:dark){body{background:#171923;color:#f3f4fa}.card{background:#202332;border-color:#35394b}.message{background:#2b3041}.message.user{background:#302c4b}.meta,.foot{color:#b4b8c8}}@media(max-width:600px){body{padding:16px 10px}.card{padding:18px;border-radius:16px}h1{font-size:21px}}</style></head><body><main class="wrap"><div class="brand">Pongy AI</div><section class="card"><h1>'+escape(shared.title)+'</h1><div class="meta">Создано '+escape(date(shared.createdAt))+' · Ссылка действительна до '+escape(date(shared.expiresAt))+'</div>'+rows+'</section><p class="foot">Опубликованная копия чата. Новые сообщения и вложения не синхронизируются.</p></main></body></html>';
}
