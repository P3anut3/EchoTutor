import { db, nowIso } from '../db.js';
import { callJsonCompletions, type LlmConfig } from './llm.js';

export interface SessionReport {
  overall_score: number;
  scores: {
    fluency: number;
    vocabulary: number;
    grammar: number;
    naturalness: number;
  };
  summary: string;
  strengths: string[];
  pronunciation_note: string;
  pronunciation_issues: Array<{
    turn_index: number;
    heard_as: string;
    likely_intended: string;
    ipa: string;
    tip: string;
    confidence: 'suspected' | 'low-stt-confidence';
  }>;
  expression_improvements: Array<{
    turn_index: number;
    original: string;
    issue_type: string;
    improved: string;
    native_alternative: string;
    reason: string;
  }>;
  chinese_reviews: Array<{
    note_id?: string;
    chinese_text: string;
    full_utterance: string;
    suggested_english: string;
    key_phrases: string[];
    explanation: string;
  }>;
  key_takeaways: Array<{
    phrase: string;
    meaning: string;
    example: string;
  }>;
  next_practice_focus: string;
}

interface MessageRow {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  has_chinese: number;
  chinese_segments_json: string | null;
  stt_meta_json: string | null;
  created_at: string;
}

interface ChineseNoteRow {
  id: string;
  message_id: string;
  chinese_segments_json: string;
  full_utterance: string;
  tutor_context: string | null;
}

export async function generateSessionReport(params: {
  sessionId: string;
  userId: string;
  scenarioName: string;
  englishLevel: string;
  llm: LlmConfig;
}): Promise<SessionReport> {
  const messages = db
    .prepare(
      `SELECT id, role, content, has_chinese, chinese_segments_json, stt_meta_json, created_at
       FROM messages
       WHERE session_id = ? AND user_id = ?
       ORDER BY created_at ASC`
    )
    .all(params.sessionId, params.userId) as unknown as MessageRow[];

  const chineseNotes = db
    .prepare(
      `SELECT id, message_id, chinese_segments_json, full_utterance, tutor_context
       FROM chinese_notes
       WHERE session_id = ? AND user_id = ?
       ORDER BY created_at ASC`
    )
    .all(params.sessionId, params.userId) as unknown as ChineseNoteRow[];

  const userMessages = messages.filter((m) => m.role === 'user');
  if (userMessages.length === 0) {
    const emptyReport: SessionReport = {
      overall_score: 0,
      scores: { fluency: 0, vocabulary: 0, grammar: 0, naturalness: 0 },
      summary: '本轮对话中你还没有发言记录，下次开口说几句英文，我就能为你生成详细的口语复盘报告！',
      strengths: [],
      pronunciation_note: '本轮暂无语音发言，未进行发音分析。',
      pronunciation_issues: [],
      expression_improvements: [],
      chinese_reviews: [],
      key_takeaways: [],
      next_practice_focus: '下次试着和私教聊 5~10 句日常话题，即使遇到不会的词也可以直接说中文，系统会自动帮你记录复盘。',
    };
    saveReport(params.sessionId, params.userId, params.llm, emptyReport);
    return emptyReport;
  }

  const transcriptLines = messages.map((m, idx) => {
    const speaker = m.role === 'user' ? 'Student' : 'Tutor';
    let extra = '';
    if (m.role === 'user' && m.has_chinese) {
      extra += ` [CONTAINED_CHINESE: ${m.chinese_segments_json}]`;
    }
    if (m.role === 'user' && m.stt_meta_json) {
      try {
        const meta = JSON.parse(m.stt_meta_json) as {
          engine?: string;
          lowConfidenceWords?: Array<{ word: string; probability?: number }>;
        };
        if (meta.lowConfidenceWords?.length) {
          extra += ` [LOW_STT_CONFIDENCE_WORDS: ${JSON.stringify(meta.lowConfidenceWords)}]`;
        }
      } catch {
        // ignore
      }
    }
    return `Turn ${idx + 1} (${speaker}): ${m.content}${extra}`;
  });

  const notesPayload = chineseNotes.map((n) => ({
    note_id: n.id,
    chinese_segments: safeParseArray(n.chinese_segments_json),
    full_utterance: n.full_utterance,
    tutor_context: n.tutor_context || '',
  }));

  const systemPrompt = `You are a seasoned, supportive English speaking coach writing a thorough post-session review report in Chinese (with English examples) for a Chinese learner.

Return a STRICT JSON object matching this exact schema:
{
  "overall_score": 0-100 integer,
  "scores": {
    "fluency": 0-100 integer,
    "vocabulary": 0-100 integer,
    "grammar": 0-100 integer,
    "naturalness": 0-100 integer
  },
  "summary": "2-3 sentences in Chinese summarizing this conversation warmly and concretely.",
  "strengths": ["2-4 concrete strengths in Chinese citing what the student did well"],
  "pronunciation_note": "Brief honest note in Chinese explaining how pronunciation analysis was inferred from speech-to-text recognition clues/word anomalies (since no acoustic phoneme scorer is attached).",
  "pronunciation_issues": [
    {
      "turn_index": 2,
      "heard_as": "word or phrase transcribed",
      "likely_intended": "what the student likely meant or the tricky word to practice",
      "ipa": "/.../",
      "tip": "Practical pronunciation tip in Chinese (tongue/lip position, stress, vowel length)",
      "confidence": "suspected" or "low-stt-confidence"
    }
  ],
  "expression_improvements": [
    {
      "turn_index": 2,
      "original": "Exact student sentence",
      "issue_type": "语法错误 | 中式英语 | 用词不够地道 | 表达可更自然 | 句子不完整",
      "improved": "Corrected natural English sentence",
      "native_alternative": "Even more idiomatic spoken English alternative",
      "reason": "Clear, concise explanation in Chinese"
    }
  ],
  "chinese_reviews": [
    {
      "note_id": "exact note_id from CHINESE_NOTES_TO_REVIEW if provided",
      "chinese_text": "the Chinese phrase the student said",
      "full_utterance": "the full original student utterance",
      "suggested_english": "How to express the entire utterance naturally in spoken English",
      "key_phrases": ["useful phrase 1", "useful phrase 2"],
      "explanation": "Brief tip in Chinese on how natives express this idea"
    }
  ],
  "key_takeaways": [
    {
      "phrase": "High-value spoken English expression",
      "meaning": "Chinese meaning",
      "example": "Short natural example sentence in English"
    }
  ],
  "next_practice_focus": "1-2 actionable suggestions in Chinese for the next session"
}

RULES:
- Be honest and evidence-based. Only cite turns that actually exist in the transcript.
- For pronunciation_issues:
  * Check for STT homophone/recognition anomalies (e.g. "sink" when context meant "think", "sheet" vs "seat", garbled words) or LOW_STT_CONFIDENCE_WORDS metadata.
  * You may also point out up to 2–3 high-frequency tricky English words the student actually used in the transcript that Chinese speakers commonly mispronounce, clearly marking them in the tip.
  * NEVER fabricate words the student never spoke. If the student typed text or spoke very little with no clear clues, return an empty array or 1-2 gentle word stress tips on words they actually used.
- For chinese_reviews: you MUST cover EVERY item in CHINESE_NOTES_TO_REVIEW preserving its exact "note_id". If CHINESE_NOTES_TO_REVIEW is empty, return [].
- For expression_improvements: focus on the most impactful 2–6 sentences from the student.
- Always respond with valid JSON only.`;

  const userPrompt = [
    `Scenario: ${params.scenarioName}`,
    `Learner Level: ${params.englishLevel}`,
    '',
    'FULL TRANSCRIPT:',
    ...transcriptLines,
    '',
    'CHINESE_NOTES_TO_REVIEW:',
    JSON.stringify(notesPayload, null, 2),
  ].join('\n');

  const rawReport = await callJsonCompletions<Partial<SessionReport>>(params.llm, [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ]);

  const normalized: SessionReport = {
    overall_score: clampScore(rawReport.overall_score, 75),
    scores: {
      fluency: clampScore(rawReport.scores?.fluency, 75),
      vocabulary: clampScore(rawReport.scores?.vocabulary, 75),
      grammar: clampScore(rawReport.scores?.grammar, 75),
      naturalness: clampScore(rawReport.scores?.naturalness, 75),
    },
    summary: rawReport.summary || '本轮对话已完成，继续保持每天开口练习！',
    strengths: Array.isArray(rawReport.strengths) ? rawReport.strengths : [],
    pronunciation_note:
      rawReport.pronunciation_note ||
      '说明：当前使用免费语音识别方案，发音建议基于语音转写异常与易错词重音规律推断；建议结合完整记录里的原声回放对照纠音。',
    pronunciation_issues: Array.isArray(rawReport.pronunciation_issues) ? rawReport.pronunciation_issues : [],
    expression_improvements: Array.isArray(rawReport.expression_improvements)
      ? rawReport.expression_improvements
      : [],
    chinese_reviews: Array.isArray(rawReport.chinese_reviews) ? rawReport.chinese_reviews : [],
    key_takeaways: Array.isArray(rawReport.key_takeaways) ? rawReport.key_takeaways : [],
    next_practice_focus:
      rawReport.next_practice_focus || '下次练习时，尝试把本轮复盘的重点表达主动用进对话里。',
  };

  // Sync generated English expressions back into chinese_notes table so the global Chinese Notebook stays rich!
  const now = nowIso();
  const updateNoteStmt = db.prepare(`
    UPDATE chinese_notes
    SET suggested_english = ?, key_phrases_json = ?, explanation = ?, updated_at = ?
    WHERE id = ? AND user_id = ?
  `);

  for (let i = 0; i < normalized.chinese_reviews.length; i++) {
    const rev = normalized.chinese_reviews[i];
    const targetId = rev.note_id || chineseNotes[i]?.id;
    if (targetId) {
      updateNoteStmt.run(
        rev.suggested_english || '',
        JSON.stringify(Array.isArray(rev.key_phrases) ? rev.key_phrases : []),
        rev.explanation || '',
        now,
        targetId,
        params.userId
      );
    }
  }

  saveReport(params.sessionId, params.userId, params.llm, normalized);
  return normalized;
}

function saveReport(sessionId: string, userId: string, llm: LlmConfig, report: SessionReport): void {
  const now = nowIso();
  db.prepare(`
    INSERT INTO session_reports (session_id, user_id, provider_used, model_used, report_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(session_id) DO UPDATE SET
      provider_used = excluded.provider_used,
      model_used = excluded.model_used,
      report_json = excluded.report_json,
      created_at = excluded.created_at
  `).run(sessionId, userId, llm.provider, llm.model, JSON.stringify(report), now);
}

export async function enrichSingleChineseNote(params: {
  llm: LlmConfig;
  fullUtterance: string;
  chineseSegments: string[];
  tutorContext?: string | null;
}): Promise<{ suggested_english: string; key_phrases: string[]; explanation: string }> {
  const res = await callJsonCompletions<{
    suggested_english?: string;
    key_phrases?: string[];
    explanation?: string;
  }>(params.llm, [
    {
      role: 'system',
      content: `You are an English speaking tutor helping a Chinese student learn how to express a sentence where they switched to Chinese.
Return STRICT JSON:
{
  "suggested_english": "Natural, idiomatic spoken English expressing the student's complete idea",
  "key_phrases": ["2-4 reusable English phrases or collocations"],
  "explanation": "Concise explanation in Chinese of why this phrasing sounds natural"
}`,
    },
    {
      role: 'user',
      content: JSON.stringify({
        tutor_asked: params.tutorContext || '',
        student_said: params.fullUtterance,
        chinese_parts: params.chineseSegments,
      }),
    },
  ]);

  return {
    suggested_english: res.suggested_english || '',
    key_phrases: Array.isArray(res.key_phrases) ? res.key_phrases : [],
    explanation: res.explanation || '',
  };
}

function clampScore(val: unknown, fallback: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(100, Math.round(num)));
}

function safeParseArray(json: string | null): string[] {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
