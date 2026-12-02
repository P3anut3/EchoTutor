import crypto from 'node:crypto';
import { Router } from 'express';
import { config } from '../config.js';
import { db, ensureUserSettings, nowIso } from '../db.js';
import { generateAuthToken, hashPassword, verifyPassword } from '../crypto.js';
import { requireAuth, type AuthedRequest } from '../middleware/auth.js';

export const authRouter = Router();

authRouter.get('/status', (_req, res) => {
  const countRow = db.prepare('SELECT COUNT(*) as cnt FROM users').get() as unknown as { cnt: number };
  res.json({
    allowRegistration: config.allowRegistration,
    hasUsers: Number(countRow?.cnt || 0) > 0,
  });
});

authRouter.post('/register', (req, res) => {
  if (!config.allowRegistration) {
    res.status(403).json({ error: '服务器已关闭新用户注册（ALLOW_REGISTRATION=false）' });
    return;
  }

  const username = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '');
  const deviceLabel = String(req.body?.deviceLabel || 'Web').slice(0, 64);

  if (username.length < 2 || username.length > 32) {
    res.status(400).json({ error: '用户名长度需在 2~32 个字符之间' });
    return;
  }
  if (!/^[a-zA-Z0-9_\u4e00-\u9fa5.-]+$/.test(username)) {
    res.status(400).json({ error: '用户名仅支持中英文、数字、下划线、点或短横线' });
    return;
  }
  if (password.length < 6 || password.length > 100) {
    res.status(400).json({ error: '密码长度至少 6 位' });
    return;
  }

  const normalized = username.toLowerCase();
  const existing = db
    .prepare('SELECT id FROM users WHERE LOWER(username) = ?')
    .get(normalized) as unknown as { id: string } | undefined;
  if (existing) {
    res.status(409).json({ error: '该用户名已被注册' });
    return;
  }

  const userId = crypto.randomUUID();
  const now = nowIso();
  const passwordHash = hashPassword(password);

  db.prepare('INSERT INTO users (id, username, password_hash, created_at) VALUES (?, ?, ?, ?)').run(
    userId,
    username,
    passwordHash,
    now
  );
  ensureUserSettings(userId);

  const { rawToken, tokenHash } = generateAuthToken();
  const expiresAt = new Date(Date.now() + config.tokenTtlDays * 24 * 60 * 60 * 1000).toISOString();
  db.prepare(
    'INSERT INTO auth_tokens (token_hash, user_id, device_label, created_at, expires_at) VALUES (?, ?, ?, ?, ?)'
  ).run(tokenHash, userId, deviceLabel, now, expiresAt);

  res.status(201).json({
    token: rawToken,
    user: { id: userId, username },
  });
});

authRouter.post('/login', (req, res) => {
  const username = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '');
  const deviceLabel = String(req.body?.deviceLabel || 'Web').slice(0, 64);

  if (!username || !password) {
    res.status(400).json({ error: '请输入用户名和密码' });
    return;
  }

  const user = db
    .prepare('SELECT id, username, password_hash FROM users WHERE LOWER(username) = ?')
    .get(username.toLowerCase()) as unknown as
    | { id: string; username: string; password_hash: string }
    | undefined;

  if (!user || !verifyPassword(password, user.password_hash)) {
    res.status(401).json({ error: '用户名或密码错误' });
    return;
  }

  ensureUserSettings(user.id);
  const { rawToken, tokenHash } = generateAuthToken();
  const now = nowIso();
  const expiresAt = new Date(Date.now() + config.tokenTtlDays * 24 * 60 * 60 * 1000).toISOString();

  db.prepare(
    'INSERT INTO auth_tokens (token_hash, user_id, device_label, created_at, expires_at) VALUES (?, ?, ?, ?, ?)'
  ).run(tokenHash, user.id, deviceLabel, now, expiresAt);

  res.json({
    token: rawToken,
    user: { id: user.id, username: user.username },
  });
});

authRouter.get('/me', requireAuth, (req: AuthedRequest, res) => {
  res.json({
    user: req.user,
    allowRegistration: config.allowRegistration,
  });
});

authRouter.post('/logout', requireAuth, (req: AuthedRequest, res) => {
  if (req.authTokenHash) {
    db.prepare('DELETE FROM auth_tokens WHERE token_hash = ?').run(req.authTokenHash);
  }
  res.json({ ok: true });
});
