import { Router } from 'express';
import { db, nowIso } from '../db.js';
import { requireAuth, type AuthedRequest } from '../middleware/auth.js';
import { resolveUserSettings } from '../services/userConfig.js';
import { enrichSingleChineseNote } from '../services/report.js';

export const notesRouter = Router();
notesRouter.use(requireAuth);

function safeArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

notesRouter.get('/', (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const status = String(req.query.status || 'all');
  const q = String(req.query.q || '').trim().toLowerCase();

  let sql = `
    SELECT n.*, s.title AS session_title, s.status AS session_status
    FROM chinese_notes n
    JOIN sessions s ON s.id = n.session_id
    WHERE n.user_id = ?
  `;
  const params: Array<string | number> = [userId];

  if (status === 'pending') {
    sql += ' AND n.mastered = 0';
  } else if (status === 'mastered') {
    sql += ' AND n.mastered = 1';
  }

  sql += ' ORDER BY n.created_at DESC';

  const rows = db.prepare(sql).all(...params) as unknown as Array<Record<string, unknown>>;

  let notes = rows.map((row) => ({
    id: row.id,
    sessionId: row.session_id,
    sessionTitle: row.session_title,
    sessionStatus: row.session_status,
    messageId: row.message_id,
    chineseSegments: safeArray(row.chinese_segments_json as string | null),
    fullUtterance: String(row.full_utterance || ''),
    tutorContext: String(row.tutor_context || ''),
    suggestedEnglish: String(row.suggested_english || ''),
    keyPhrases: safeArray(row.key_phrases_json as string | null),
    explanation: String(row.explanation || ''),
    mastered: Boolean(row.mastered),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));

  if (q) {
    notes = notes.filter(
      (n) =>
        n.fullUtterance.toLowerCase().includes(q) ||
        n.suggestedEnglish.toLowerCase().includes(q) ||
        n.chineseSegments.some((s) => s.toLowerCase().includes(q)) ||
        n.keyPhrases.some((p) => p.toLowerCase().includes(q))
    );
  }

  const totalCount = rows.length;
  const masteredCount = rows.filter((r) => Boolean(r.mastered)).length;

  res.json({
    notes,
    stats: {
      total: totalCount,
      mastered: masteredCount,
      pending: totalCount - masteredCount,
    },
  });
});

notesRouter.patch('/:id', (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const noteId = req.params.id;
  const existing = db
    .prepare('SELECT * FROM chinese_notes WHERE id = ? AND user_id = ?')
    .get(noteId, userId) as unknown as Record<string, unknown> | undefined;

  if (!existing) {
    res.status(404).json({ error: '未找到该中文复盘记录' });
    return;
  }

  const mastered =
    typeof req.body?.mastered === 'boolean' ? (req.body.mastered ? 1 : 0) : Number(existing.mastered);
  const suggestedEnglish =
    typeof req.body?.suggestedEnglish === 'string'
      ? req.body.suggestedEnglish.trim()
      : (existing.suggested_english as string | null);
  const explanation =
    typeof req.body?.explanation === 'string'
      ? req.body.explanation.trim()
      : (existing.explanation as string | null);

  const now = nowIso();
  db.prepare(
    `UPDATE chinese_notes
     SET mastered = ?, suggested_english = ?, explanation = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`
  ).run(mastered, suggestedEnglish, explanation, now, noteId, userId);

  res.json({
    ok: true,
    id: noteId,
    mastered: Boolean(mastered),
    suggestedEnglish: suggestedEnglish || '',
    explanation: explanation || '',
    updatedAt: now,
  });
});

notesRouter.post('/:id/enrich', async (req: AuthedRequest, res) => {
  try {
    const userId = req.user!.id;
    const noteId = req.params.id;
    const settings = resolveUserSettings(userId);

    const existing = db
      .prepare('SELECT * FROM chinese_notes WHERE id = ? AND user_id = ?')
      .get(noteId, userId) as unknown as Record<string, unknown> | undefined;

    if (!existing) {
      res.status(404).json({ error: '未找到该中文复盘记录' });
      return;
    }

    const enriched = await enrichSingleChineseNote({
      llm: settings.activeLlm,
      fullUtterance: String(existing.full_utterance || ''),
      chineseSegments: safeArray(existing.chinese_segments_json as string | null),
      tutorContext: existing.tutor_context as string | null,
    });

    const now = nowIso();
    db.prepare(
      `UPDATE chinese_notes
       SET suggested_english = ?, key_phrases_json = ?, explanation = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`
    ).run(
      enriched.suggested_english,
      JSON.stringify(enriched.key_phrases),
      enriched.explanation,
      now,
      noteId,
      userId
    );

    res.json({
      id: noteId,
      suggestedEnglish: enriched.suggested_english,
      keyPhrases: enriched.key_phrases,
      explanation: enriched.explanation,
      updatedAt: now,
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : '生成英文建议失败',
    });
  }
});

notesRouter.delete('/:id', (req: AuthedRequest, res) => {
  const result = db
    .prepare('DELETE FROM chinese_notes WHERE id = ? AND user_id = ?')
    .run(req.params.id, req.user!.id);
  if (result.changes === 0) {
    res.status(404).json({ error: '未找到该记录' });
    return;
  }
  res.json({ ok: true });
});
