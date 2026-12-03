import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import { config } from '../config.js';
import { db, nowIso } from '../db.js';
import { requireAuth, type AuthedRequest } from '../middleware/auth.js';
import { resolveUserSettings } from '../services/userConfig.js';
import { getScenarioById, SCENARIOS } from '../services/scenarios.js';
import { detectChineseSegments } from '../services/chinese.js';
import { generateTutorReply } from '../services/llm.js';
import { transcribeAudioFile } from '../services/stt.js';
import { synthesizeSpeechToFile } from '../services/tts.js';
import { generateSessionReport } from '../services/report.js';

export const sessionsRouter = Router();
sessionsRouter.use(requireAuth);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, config.audioDir),
  filename: (_req, file, cb) => {
    const ext = inferAudioExt(file.mimetype, file.originalname);
    cb(null, `usr_${crypto.randomUUID()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 25 * 1024 * 1024 },
});

function inferAudioExt(mime: string, original: string): string {
  const fromName = path.extname(original || '').toLowerCase();
  if (['.webm', '.mp4', '.m4a', '.ogg', '.wav', '.mp3'].includes(fromName)) {
    return fromName;
  }
  if (mime.includes('mp4') || mime.includes('m4a')) return '.mp4';
  if (mime.includes('ogg')) return '.ogg';
  if (mime.includes('wav')) return '.wav';
  if (mime.includes('mpeg') || mime.includes('mp3')) return '.mp3';
  return '.webm';
}

interface SessionSummaryRow {
  id: string;
  title: string;
  scenario_id: string;
  english_level: string;
  provider_used: string;
  model_used: string;
  status: string;
  started_at: string;
  ended_at: string | null;
  updated_at: string;
  message_count: number;
  user_turn_count: number;
  chinese_count: number;
  last_message: string | null;
  report_json: string | null;
}

function formatMessage(row: Record<string, unknown>) {
  return {
    id: row.id,
    sessionId: row.session_id,
    role: row.role,
    content: row.content,
    audioFile: row.audio_file || null,
    hasChinese: Boolean(row.has_chinese),
    chineseSegments: safeJson(row.chinese_segments_json as string | null, []),
    sttMeta: safeJson(row.stt_meta_json as string | null, null),
    englishGuardRewritten: Boolean(row.english_guard_rewritten),
    createdAt: row.created_at,
  };
}

function formatChineseNote(row: Record<string, unknown>) {
  return {
    id: row.id,
    sessionId: row.session_id,
    messageId: row.message_id,
    chineseSegments: safeJson(row.chinese_segments_json as string | null, []),
    fullUtterance: row.full_utterance,
    tutorContext: row.tutor_context || '',
    suggestedEnglish: row.suggested_english || '',
    keyPhrases: safeJson(row.key_phrases_json as string | null, []),
    explanation: row.explanation || '',
    mastered: Boolean(row.mastered),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function safeJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

sessionsRouter.get('/', (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const rows = db
    .prepare(
      `SELECT s.*,
        (SELECT COUNT(*) FROM messages m WHERE m.session_id = s.id) AS message_count,
        (SELECT COUNT(*) FROM messages m WHERE m.session_id = s.id AND m.role = 'user') AS user_turn_count,
        (SELECT COUNT(*) FROM chinese_notes n WHERE n.session_id = s.id) AS chinese_count,
        (SELECT m.content FROM messages m WHERE m.session_id = s.id ORDER BY m.created_at DESC LIMIT 1) AS last_message,
        r.report_json
       FROM sessions s
       LEFT JOIN session_reports r ON r.session_id = s.id
       WHERE s.user_id = ?
       ORDER BY CASE WHEN s.status = 'active' THEN 0 ELSE 1 END, s.updated_at DESC`
    )
    .all(userId) as unknown as SessionSummaryRow[];

  const list = rows.map((r) => {
    const report = safeJson<{ overall_score?: number; summary?: string } | null>(r.report_json, null);
    return {
      id: r.id,
      title: r.title,
      scenarioId: r.scenario_id,
      englishLevel: r.english_level,
      providerUsed: r.provider_used,
      modelUsed: r.model_used,
      status: r.status,
      startedAt: r.started_at,
      endedAt: r.ended_at,
      updatedAt: r.updated_at,
      messageCount: Number(r.message_count || 0),
      userTurnCount: Number(r.user_turn_count || 0),
      chineseCount: Number(r.chinese_count || 0),
      lastMessagePreview: r.last_message ? String(r.last_message).slice(0, 90) : '',
      hasReport: Boolean(r.report_json),
      overallScore: report?.overall_score ?? null,
      reportSummary: report?.summary ?? null,
    };
  });

  res.json({ sessions: list });
});

sessionsRouter.get('/active', (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const active = db
    .prepare(
      `SELECT * FROM sessions
       WHERE user_id = ? AND status = 'active'
       ORDER BY updated_at DESC
       LIMIT 1`
    )
    .get(userId) as unknown as Record<string, unknown> | undefined;

  if (!active) {
    res.json({ session: null, messages: [] });
    return;
  }

  const messages = db
    .prepare('SELECT * FROM messages WHERE session_id = ? AND user_id = ? ORDER BY created_at ASC')
    .all(active.id as string, userId) as unknown as Record<string, unknown>[];

  res.json({
    session: {
      id: active.id,
      title: active.title,
      scenarioId: active.scenario_id,
      scenarioPrompt: active.scenario_prompt,
      englishLevel: active.english_level,
      providerUsed: active.provider_used,
      modelUsed: active.model_used,
      status: active.status,
      startedAt: active.started_at,
      endedAt: active.ended_at,
      updatedAt: active.updated_at,
    },
    messages: messages.map(formatMessage),
  });
});

sessionsRouter.post('/', async (req: AuthedRequest, res) => {
  try {
    const userId = req.user!.id;
    const settings = resolveUserSettings(userId);
    const scenarioId = String(req.body?.scenarioId || 'daily-free-talk');
    const customTopic = String(req.body?.customTopic || '').trim();
    const customTitle = String(req.body?.title || '').trim().slice(0, 48);
    const englishLevel = ['beginner', 'intermediate', 'advanced'].includes(req.body?.englishLevel)
      ? (req.body.englishLevel as 'beginner' | 'intermediate' | 'advanced')
      : settings.row.english_level;

    const preset = getScenarioById(scenarioId) || SCENARIOS[0];
    const isCustom = scenarioId === 'custom' && customTopic.length > 0;

    let baseTitle = customTitle || (isCustom ? `自定义：${customTopic.slice(0, 28)}` : preset.name);
    if (!customTitle) {
      // Distinguish concurrent sessions with the same scenario automatically (e.g. 日常自由聊 #2)
      const sameTitleCountRow = db
        .prepare('SELECT COUNT(*) AS cnt FROM sessions WHERE user_id = ? AND (title = ? OR title LIKE ?)')
        .get(userId, baseTitle, `${baseTitle} #%`) as unknown as { cnt: number };
      const existingCnt = Number(sameTitleCountRow?.cnt || 0);
      if (existingCnt > 0) {
        baseTitle = `${baseTitle} #${existingCnt + 1}`;
      }
    }
    const title = baseTitle;
    const scenarioPrompt = isCustom
      ? `Have a natural, engaging spoken English conversation focused on this custom topic chosen by the student: "${customTopic}".`
      : preset.prompt;

    let greeting = isCustom
      ? `Hi! I'd love to talk about "${customTopic}" with you today. To get started, what's the first thing that comes to your mind about this topic?`
      : preset.openingGreeting[englishLevel];

    // If custom topic contains Chinese, generate a clean English-only opening via LLM if configured, else use clean generic English opening
    if (isCustom && /[\u4e00-\u9fff]/.test(customTopic)) {
      if (settings.activeLlm.apiKey) {
        try {
          const generated = await generateTutorReply({
            llm: settings.activeLlm,
            scenarioPrompt,
            englishLevel,
            history: [
              {
                role: 'user',
                content: `Let's start our English conversation about: ${customTopic}`,
              },
            ],
            userHasChinese: true,
          });
          greeting = generated.reply;
        } catch {
          greeting =
            "Hi! I'm excited to practice English with you on your chosen topic today. How would you like to kick off our conversation?";
        }
      } else {
        greeting =
          "Hi! I'm excited to practice English with you on your chosen topic today. How would you like to kick off our conversation?";
      }
    }

    const sessionId = crypto.randomUUID();
    const now = nowIso();

    db.prepare(`
      INSERT INTO sessions (
        id, user_id, title, scenario_id, scenario_prompt, english_level,
        provider_used, model_used, status, started_at, ended_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, NULL, ?)
    `).run(
      sessionId,
      userId,
      title,
      isCustom ? 'custom' : preset.id,
      scenarioPrompt,
      englishLevel,
      settings.activeLlm.provider,
      settings.activeLlm.model,
      now,
      now
    );

    // Synthesize opening tutor greeting audio
    const greetingAudio = await synthesizeSpeechToFile({
      text: greeting,
      ttsMode: settings.row.tts_mode,
      voice: settings.row.tts_voice,
      rate: settings.row.tts_rate,
      ttsConfig: settings.ttsConfig,
      fallbackOpenAiKey: settings.openAiKey,
    });

    const msgId = crypto.randomUUID();
    db.prepare(`
      INSERT INTO messages (
        id, session_id, user_id, role, content, audio_file,
        has_chinese, chinese_segments_json, stt_meta_json, english_guard_rewritten, created_at
      ) VALUES (?, ?, ?, 'assistant', ?, ?, 0, NULL, NULL, 0, ?)
    `).run(msgId, sessionId, userId, greeting, greetingAudio, now);

    const session = {
      id: sessionId,
      title,
      scenarioId: isCustom ? 'custom' : preset.id,
      scenarioPrompt,
      englishLevel,
      providerUsed: settings.activeLlm.provider,
      modelUsed: settings.activeLlm.model,
      status: 'active',
      startedAt: now,
      endedAt: null,
      updatedAt: now,
    };

    res.status(201).json({
      session,
      messages: [
        {
          id: msgId,
          sessionId,
          role: 'assistant',
          content: greeting,
          audioFile: greetingAudio,
          hasChinese: false,
          chineseSegments: [],
          sttMeta: null,
          englishGuardRewritten: false,
          createdAt: now,
        },
      ],
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : '创建对话失败' });
  }
});

sessionsRouter.get('/:id', (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const sessionId = req.params.id;

  const sessionRow = db
    .prepare('SELECT * FROM sessions WHERE id = ? AND user_id = ?')
    .get(sessionId, userId) as unknown as Record<string, unknown> | undefined;

  if (!sessionRow) {
    res.status(404).json({ error: '未找到该对话记录' });
    return;
  }

  const messages = db
    .prepare('SELECT * FROM messages WHERE session_id = ? AND user_id = ? ORDER BY created_at ASC')
    .all(sessionId, userId) as unknown as Record<string, unknown>[];

  const reportRow = db
    .prepare('SELECT * FROM session_reports WHERE session_id = ? AND user_id = ?')
    .get(sessionId, userId) as unknown as Record<string, unknown> | undefined;

  const notes = db
    .prepare('SELECT * FROM chinese_notes WHERE session_id = ? AND user_id = ? ORDER BY created_at ASC')
    .all(sessionId, userId) as unknown as Record<string, unknown>[];

  res.json({
    session: {
      id: sessionRow.id,
      title: sessionRow.title,
      scenarioId: sessionRow.scenario_id,
      scenarioPrompt: sessionRow.scenario_prompt,
      englishLevel: sessionRow.english_level,
      providerUsed: sessionRow.provider_used,
      modelUsed: sessionRow.model_used,
      status: sessionRow.status,
      startedAt: sessionRow.started_at,
      endedAt: sessionRow.ended_at,
      updatedAt: sessionRow.updated_at,
    },
    messages: messages.map(formatMessage),
    report: reportRow
      ? {
          ...safeJson<Record<string, unknown>>(reportRow.report_json as string, {}),
          _meta: {
            sessionId,
            providerUsed: reportRow.provider_used,
            modelUsed: reportRow.model_used,
            createdAt: reportRow.created_at,
          },
        }
      : null,
    chineseNotes: notes.map(formatChineseNote),
  });
});

sessionsRouter.patch('/:id', (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const sessionId = req.params.id;
  const title = String(req.body?.title || '').trim().slice(0, 48);

  if (!title) {
    res.status(400).json({ error: '会话标题不能为空' });
    return;
  }

  const now = nowIso();
  const result = db
    .prepare('UPDATE sessions SET title = ?, updated_at = ? WHERE id = ? AND user_id = ?')
    .run(title, now, sessionId, userId);

  if (result.changes === 0) {
    res.status(404).json({ error: '未找到该对话' });
    return;
  }

  res.json({ ok: true, id: sessionId, title, updatedAt: now });
});

sessionsRouter.post('/:id/messages', upload.single('audio'), async (req: AuthedRequest, res) => {
  const uploadedFile = req.file;
  try {
    const userId = req.user!.id;
    const sessionId = req.params.id;
    const settings = resolveUserSettings(userId);

    const sessionRow = db
      .prepare('SELECT * FROM sessions WHERE id = ? AND user_id = ?')
      .get(sessionId, userId) as unknown as Record<string, unknown> | undefined;

    if (!sessionRow) {
      cleanupFile(uploadedFile?.path);
      res.status(404).json({ error: '未找到该对话' });
      return;
    }

    if (sessionRow.status !== 'active') {
      cleanupFile(uploadedFile?.path);
      res.status(400).json({ error: '该轮对话已结束，请开启新一轮练习' });
      return;
    }

    if (!settings.activeLlm.apiKey) {
      cleanupFile(uploadedFile?.path);
      res.status(400).json({
        error: `尚未配置 ${settings.activeLlm.provider.toUpperCase()} API Key，请先到「设置」填写 API Key`,
      });
      return;
    }

    let userText = String(req.body?.text || '').trim();
    let sttMeta: Record<string, unknown> | null = null;
    const userAudioFilename = uploadedFile ? path.basename(uploadedFile.path) : null;

    if (uploadedFile && !userText) {
      const transcribed = await transcribeAudioFile({
        filePath: uploadedFile.path,
        sttMode: settings.row.stt_mode,
        sttConfig: settings.sttConfig,
        fallbackOpenAiKey: settings.openAiKey,
      });
      userText = transcribed.text;
      sttMeta = transcribed.meta as unknown as Record<string, unknown>;
    } else if (userText && req.body?.sttEngine === 'browser') {
      sttMeta = { engine: 'browser' };
    }

    if (!userText) {
      cleanupFile(uploadedFile?.path);
      res.status(400).json({ error: '请输入内容或录制语音后再发送' });
      return;
    }

    // Grab conversation history BEFORE inserting new turn (also tells us preceding tutor message for Chinese context)
    const priorMessages = db
      .prepare('SELECT role, content FROM messages WHERE session_id = ? AND user_id = ? ORDER BY created_at ASC')
      .all(sessionId, userId) as unknown as Array<{ role: 'user' | 'assistant'; content: string }>;

    const lastTutorMsg = [...priorMessages].reverse().find((m) => m.role === 'assistant')?.content || '';

    // Requirement #2: detect and save Chinese utterances automatically
    const chineseCheck = detectChineseSegments(userText);

    const userMsgId = crypto.randomUUID();
    const userCreatedAt = nowIso();

    db.prepare(`
      INSERT INTO messages (
        id, session_id, user_id, role, content, audio_file,
        has_chinese, chinese_segments_json, stt_meta_json, english_guard_rewritten, created_at
      ) VALUES (?, ?, ?, 'user', ?, ?, ?, ?, ?, 0, ?)
    `).run(
      userMsgId,
      sessionId,
      userId,
      userText,
      userAudioFilename,
      chineseCheck.hasChinese ? 1 : 0,
      chineseCheck.hasChinese ? JSON.stringify(chineseCheck.segments) : null,
      sttMeta ? JSON.stringify(sttMeta) : null,
      userCreatedAt
    );

    let createdNote: Record<string, unknown> | null = null;
    if (chineseCheck.hasChinese) {
      const noteId = crypto.randomUUID();
      db.prepare(`
        INSERT INTO chinese_notes (
          id, user_id, session_id, message_id, chinese_segments_json,
          full_utterance, tutor_context, suggested_english, key_phrases_json, explanation,
          mastered, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, 0, ?, ?)
      `).run(
        noteId,
        userId,
        sessionId,
        userMsgId,
        JSON.stringify(chineseCheck.segments),
        userText,
        lastTutorMsg,
        userCreatedAt,
        userCreatedAt
      );
      createdNote = {
        id: noteId,
        sessionId,
        messageId: userMsgId,
        chineseSegments: chineseCheck.segments,
        fullUtterance: userText,
        tutorContext: lastTutorMsg,
        suggestedEnglish: '',
        keyPhrases: [],
        explanation: '',
        mastered: false,
        createdAt: userCreatedAt,
        updatedAt: userCreatedAt,
      };
    }

    // Requirement #3: strictly English-only reply (with 3-layer enforcement)
    const tutorResult = await generateTutorReply({
      llm: settings.activeLlm,
      scenarioPrompt: String(sessionRow.scenario_prompt || ''),
      englishLevel: (sessionRow.english_level as 'beginner' | 'intermediate' | 'advanced') || 'intermediate',
      history: [...priorMessages, { role: 'user', content: userText }],
      userHasChinese: chineseCheck.hasChinese,
    });

    // Synthesize English tutor voice (Edge TTS / OpenAI TTS)
    const tutorAudioFile = await synthesizeSpeechToFile({
      text: tutorResult.reply,
      ttsMode: settings.row.tts_mode,
      voice: settings.row.tts_voice,
      rate: settings.row.tts_rate,
      ttsConfig: settings.ttsConfig,
      fallbackOpenAiKey: settings.openAiKey,
    });

    const assistantMsgId = crypto.randomUUID();
    const assistantCreatedAt = new Date(Date.now() + 10).toISOString();

    db.prepare(`
      INSERT INTO messages (
        id, session_id, user_id, role, content, audio_file,
        has_chinese, chinese_segments_json, stt_meta_json, english_guard_rewritten, created_at
      ) VALUES (?, ?, ?, 'assistant', ?, ?, 0, NULL, NULL, ?, ?)
    `).run(
      assistantMsgId,
      sessionId,
      userId,
      tutorResult.reply,
      tutorAudioFile,
      tutorResult.rewrittenByGuard ? 1 : 0,
      assistantCreatedAt
    );

    db.prepare(
      'UPDATE sessions SET updated_at = ?, provider_used = ?, model_used = ? WHERE id = ? AND user_id = ?'
    ).run(assistantCreatedAt, settings.activeLlm.provider, settings.activeLlm.model, sessionId, userId);

    res.json({
      userMessage: {
        id: userMsgId,
        sessionId,
        role: 'user',
        content: userText,
        audioFile: userAudioFilename,
        hasChinese: chineseCheck.hasChinese,
        chineseSegments: chineseCheck.segments,
        sttMeta,
        englishGuardRewritten: false,
        createdAt: userCreatedAt,
      },
      assistantMessage: {
        id: assistantMsgId,
        sessionId,
        role: 'assistant',
        content: tutorResult.reply,
        audioFile: tutorAudioFile,
        hasChinese: false,
        chineseSegments: [],
        sttMeta: null,
        englishGuardRewritten: tutorResult.rewrittenByGuard,
        createdAt: assistantCreatedAt,
      },
      chineseNote: createdNote,
    });
  } catch (err) {
    console.error('[Session Message Error]', err);
    res.status(400).json({
      error: err instanceof Error ? err.message : '发送消息失败，请稍后重试',
    });
  }
});

// Explicit exit: user clicks "结束本次对话并生成复盘报告"
sessionsRouter.post('/:id/end', async (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const sessionId = req.params.id;
  const settings = resolveUserSettings(userId);

  const sessionRow = db
    .prepare('SELECT * FROM sessions WHERE id = ? AND user_id = ?')
    .get(sessionId, userId) as unknown as Record<string, unknown> | undefined;

  if (!sessionRow) {
    res.status(404).json({ error: '未找到该对话' });
    return;
  }

  if (sessionRow.status === 'completed') {
    const existingReport = db
      .prepare('SELECT report_json FROM session_reports WHERE session_id = ? AND user_id = ?')
      .get(sessionId, userId) as unknown as { report_json: string } | undefined;
    res.json({
      sessionId,
      status: 'completed',
      endedAt: sessionRow.ended_at,
      report: existingReport ? safeJson(existingReport.report_json, null) : null,
      reportError: null,
    });
    return;
  }

  const endedAt = nowIso();
  db.prepare(`UPDATE sessions SET status = 'analyzing', updated_at = ? WHERE id = ? AND user_id = ?`).run(
    endedAt,
    sessionId,
    userId
  );

  let report = null;
  let reportError: string | null = null;

  try {
    report = await generateSessionReport({
      sessionId,
      userId,
      scenarioName: String(sessionRow.title || '日常对话'),
      englishLevel: String(sessionRow.english_level || 'intermediate'),
      llm: settings.activeLlm,
    });
  } catch (err) {
    reportError = err instanceof Error ? err.message : '生成分析报告失败，可在详情页重试';
    console.error('[End Session Report Error]', reportError);
  }

  db.prepare(
    `UPDATE sessions SET status = 'completed', ended_at = ?, updated_at = ? WHERE id = ? AND user_id = ?`
  ).run(endedAt, nowIso(), sessionId, userId);

  res.json({
    sessionId,
    status: 'completed',
    endedAt,
    report,
    reportError,
  });
});

sessionsRouter.post('/:id/regenerate-report', async (req: AuthedRequest, res) => {
  try {
    const userId = req.user!.id;
    const sessionId = req.params.id;
    const settings = resolveUserSettings(userId);

    const sessionRow = db
      .prepare('SELECT * FROM sessions WHERE id = ? AND user_id = ?')
      .get(sessionId, userId) as unknown as Record<string, unknown> | undefined;

    if (!sessionRow) {
      res.status(404).json({ error: '未找到该对话' });
      return;
    }

    const report = await generateSessionReport({
      sessionId,
      userId,
      scenarioName: String(sessionRow.title || '日常对话'),
      englishLevel: String(sessionRow.english_level || 'intermediate'),
      llm: settings.activeLlm,
    });

    res.json({ report });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : '重新生成报告失败',
    });
  }
});

sessionsRouter.delete('/:id', (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const sessionId = req.params.id;

  const audioRows = db
    .prepare('SELECT audio_file FROM messages WHERE session_id = ? AND user_id = ? AND audio_file IS NOT NULL')
    .all(sessionId, userId) as unknown as Array<{ audio_file: string }>;

  const result = db.prepare('DELETE FROM sessions WHERE id = ? AND user_id = ?').run(sessionId, userId);
  if (result.changes === 0) {
    res.status(404).json({ error: '未找到该对话' });
    return;
  }

  for (const row of audioRows) {
    if (row.audio_file) {
      cleanupFile(path.join(config.audioDir, path.basename(row.audio_file)));
    }
  }

  res.json({ ok: true });
});

function cleanupFile(filePath?: string) {
  if (!filePath) return;
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {
    // ignore cleanup errors
  }
}
