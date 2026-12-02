import type { Request, Response, NextFunction } from 'express';
import { db } from '../db.js';
import { hashToken } from '../crypto.js';

export interface AuthUser {
  id: string;
  username: string;
}

export interface AuthedRequest extends Request {
  user?: AuthUser;
  authTokenHash?: string;
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  let rawToken = '';
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    rawToken = authHeader.slice(7).trim();
  } else if (typeof req.query.token === 'string' && req.query.token.trim()) {
    // Allows <audio src="/api/audio/xxx?token=..."> playback cleanly on iOS/Android Safari
    rawToken = req.query.token.trim();
  }

  if (!rawToken) {
    res.status(401).json({ error: '请先登录' });
    return;
  }

  const tokenHash = hashToken(rawToken);
  const row = db
    .prepare(
      `SELECT t.token_hash, t.expires_at, u.id, u.username
       FROM auth_tokens t
       JOIN users u ON u.id = t.user_id
       WHERE t.token_hash = ?`
    )
    .get(tokenHash) as unknown as
    | { token_hash: string; expires_at: string; id: string; username: string }
    | undefined;

  if (!row) {
    res.status(401).json({ error: '登录已失效，请重新登录' });
    return;
  }

  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM auth_tokens WHERE token_hash = ?').run(tokenHash);
    res.status(401).json({ error: '登录已过期，请重新登录' });
    return;
  }

  req.user = { id: row.id, username: row.username };
  req.authTokenHash = tokenHash;
  next();
}
