import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

// Isolate test database & audio directory BEFORE importing server modules
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'echotutor-test-'));
process.env.DATA_DIR = tmpDir;
process.env.APP_SECRET = 'test-secret-key-for-automated-tests-123456';
process.env.ALLOW_REGISTRATION = 'true';

const { createApp } = await import('./index.js');
const { containsChinese, detectChineseSegments } = await import('./services/chinese.js');
const { db } = await import('./db.js');

// Mock OpenAI / DeepSeek compatible API server
let llmCallLog: Array<{ model: string; messages: Array<{ role: string; content: string }> }> = [];
let forceChineseReplyOnce = false;

const mockLlmServer = http.createServer(async (req, res) => {
  if (req.method === 'POST' && req.url?.endsWith('/chat/completions')) {
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
      model: string;
      messages: Array<{ role: string; content: string }>;
      response_format?: { type: string };
    };

    llmCallLog.push({ model: body.model, messages: body.messages });
    const sysPrompt = body.messages[0]?.content || '';
    const lastUser = [...body.messages].reverse().find((m) => m.role === 'user')?.content || '';

    let content = "That's really interesting! Tell me more about how you felt about it.";

    if (sysPrompt.includes('Rewrite the following tutor message into 100% pure')) {
      content =
        'Oh, working overtime sounds really exhausting! How did you unwind once you finally got off work?';
    } else if (sysPrompt.includes('writing a thorough post-session review report')) {
      // Extract scenario & note_id from prompt so each session gets a uniquely identifiable report
      const scenarioMatch = lastUser.match(/^Scenario:\s*(.+)$/m);
      const scenarioName = scenarioMatch?.[1]?.trim() || '日常对话';
      const noteIdMatch = lastUser.match(/"note_id":\s*"([^"]+)"/);
      const noteId = noteIdMatch?.[1];
      const hasIced = lastUser.includes('去冰半糖');
      const hasDelay = lastUser.includes('项目延期了');
      content = JSON.stringify({
        overall_score: hasIced ? 91 : hasDelay ? 78 : 84,
        scores: { fluency: 82, vocabulary: 80, grammar: 85, naturalness: 88 },
        summary: `【${scenarioName}】本轮复盘总结：${hasIced ? '点咖啡表达清晰' : hasDelay ? '职场进度沟通到位' : '对话节奏很自然'}。`,
        strengths: ['能够围绕日常话题完整表达情绪', '回复节奏自然，互动感强'],
        pronunciation_note: '基于语音转写结果分析，无明显误识别。',
        pronunciation_issues: [
          {
            turn_index: 2,
            heard_as: 'very tired',
            likely_intended: 'tired',
            ipa: '/ˈtaɪərd/',
            tip: '注意双元音 /aɪə/ 饱满滑向卷舌音，不要吞掉尾音 d。',
            confidence: 'suspected',
          },
        ],
        expression_improvements: [
          {
            turn_index: 2,
            original: 'Today I am very tired because 加班太累了.',
            issue_type: '中式英语',
            improved: 'I am really tired today because I had to work overtime.',
            native_alternative: "I'm completely wiped out from working overtime today.",
            reason: '英文里“加班”常用 work overtime，“累坏了”用 exhausted 或 wiped out 更地道。',
          },
        ],
        chinese_reviews: noteId
          ? [
              {
                note_id: noteId,
                chinese_text: hasIced ? '去冰半糖' : hasDelay ? '项目延期了' : '加班太累了',
                full_utterance: hasIced
                  ? 'I want a latte, 去冰半糖 please.'
                  : hasDelay
                    ? 'Sorry, our 项目延期了.'
                    : 'Today I am very tired because 加班太累了.',
                suggested_english: hasIced
                  ? 'Could I get a latte with no ice and half sugar, please?'
                  : hasDelay
                    ? 'Sorry, our project has been delayed.'
                    : "I'm exhausted today because I had to work overtime.",
                key_phrases: hasIced
                  ? ['no ice', 'half sugar']
                  : hasDelay
                    ? ['be delayed', 'behind schedule']
                    : ['work overtime', 'exhausted', 'wiped out'],
                explanation: '地道日常表达建议。',
              },
            ]
          : [],
        key_takeaways: [
          {
            phrase: 'work overtime',
            meaning: '加班',
            example: 'I had to work overtime twice this week.',
          },
        ],
        next_practice_focus: '下次练习可以多尝试用 exhausted / swamped 替代 very tired / very busy。',
      });
    } else if (sysPrompt.includes('helping a Chinese student learn how to express')) {
      content = JSON.stringify({
        suggested_english: 'I want to take a day off tomorrow.',
        key_phrases: ['take a day off'],
        explanation: '“请假一天”最常用的口语表达是 take a day off。',
      });
    } else if (lastUser.includes('Connection successful')) {
      content = 'Hello! Connection successful.';
    } else if (forceChineseReplyOnce) {
      forceChineseReplyOnce = false;
      // Deliberately return Chinese to verify our Layer-3 English-only output guard!
      content = '哦，听起来你今天加班太累了！下班后你怎么放松的？';
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        id: 'mock-cmpl-1',
        choices: [{ index: 0, message: { role: 'assistant', content } }],
      })
    );
    return;
  }
  res.writeHead(404);
  res.end('not found');
});

const app = createApp();
let appServer: http.Server;
let appBaseUrl = '';
let mockLlmBaseUrl = '';

test.before(async () => {
  await new Promise<void>((resolve) => {
    mockLlmServer.listen(0, '127.0.0.1', () => {
      const addr = mockLlmServer.address() as AddressInfo;
      mockLlmBaseUrl = `http://127.0.0.1:${addr.port}/v1`;
      resolve();
    });
  });

  appServer = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => appServer.once('listening', () => resolve()));
  const appAddr = appServer.address() as AddressInfo;
  appBaseUrl = `http://127.0.0.1:${appAddr.port}`;
});

test.after(async () => {
  await new Promise<void>((resolve) => appServer.close(() => resolve()));
  await new Promise<void>((resolve) => mockLlmServer.close(() => resolve()));
  try {
    db.close();
  } catch {
    // ignore
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

async function apiJson<T>(
  endpoint: string,
  options: { method?: string; token?: string; body?: unknown } = {}
): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = {};
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${appBaseUrl}${endpoint}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = (await res.json()) as T;
  return { status: res.status, data };
}

test('1. Chinese segment detector handles pure EN, pure ZH, and mixed utterances', () => {
  assert.deepEqual(detectChineseSegments('Hello, how are you doing today?'), {
    hasChinese: false,
    segments: [],
  });
  assert.deepEqual(detectChineseSegments('我今天加班太累了，想请假'), {
    hasChinese: true,
    segments: ['我今天加班太累了，想请假'],
  });
  assert.deepEqual(
    detectChineseSegments('Today I am very tired because 加班太累了, I want to 请假 tomorrow.'),
    {
      hasChinese: true,
      segments: ['加班太累了', '请假'],
    }
  );
  assert.equal(containsChinese('Pure English sentence!'), false);
  assert.equal(containsChinese('Mixed 中文 sentence'), true);
});

test('2. End-to-end flow: multi-device sync, DeepSeek/OpenAI settings, Chinese auto-capture, English-only guard, explicit exit & report', async () => {
  // Register primary user (Device A - Phone)
  const reg = await apiJson<{ token: string; user: { id: string; username: string } }>(
    '/api/auth/register',
    { method: 'POST', body: { username: 'learner1', password: 'password123', deviceLabel: 'Phone' } }
  );
  assert.equal(reg.status, 201);
  const phoneToken = reg.data.token;

  // Login same account from Device B (Laptop) for cross-device sync
  const loginLaptop = await apiJson<{ token: string; user: { id: string; username: string } }>(
    '/api/auth/login',
    { method: 'POST', body: { username: 'learner1', password: 'password123', deviceLabel: 'Laptop' } }
  );
  assert.equal(loginLaptop.status, 200);
  const laptopToken = loginLaptop.data.token;

  // Configure both DeepSeek & OpenAI compatible providers on Phone (TTS set to browser in test for speed)
  const updateRes = await apiJson<{
    activeProvider: string;
    providers: { deepseek: { hasApiKey: boolean; apiKeyMasked: string }; openai: { hasApiKey: boolean } };
  }>('/api/settings', {
    method: 'PUT',
    token: phoneToken,
    body: {
      activeProvider: 'deepseek',
      providers: {
        deepseek: {
          baseUrl: mockLlmBaseUrl,
          apiKey: 'sk-deepseek-test-key-9999',
          model: 'deepseek-chat',
        },
        openai: {
          baseUrl: mockLlmBaseUrl,
          apiKey: 'sk-openai-test-key-8888',
          model: 'gpt-4o-mini',
        },
      },
      ttsMode: 'browser',
      englishLevel: 'intermediate',
    },
  });
  assert.equal(updateRes.status, 200);
  assert.equal(updateRes.data.activeProvider, 'deepseek');
  assert.equal(updateRes.data.providers.deepseek.hasApiKey, true);
  assert.equal(updateRes.data.providers.openai.hasApiKey, true);
  assert.ok(!updateRes.data.providers.deepseek.apiKeyMasked.includes('9999') || updateRes.data.providers.deepseek.apiKeyMasked.includes('••••'));

  // Test LLM connection for BOTH DeepSeek and OpenAI profiles
  const testDs = await apiJson<{ ok: boolean; reply: string }>('/api/settings/test-llm', {
    method: 'POST',
    token: laptopToken,
    body: { provider: 'deepseek' },
  });
  assert.equal(testDs.status, 200);
  assert.equal(testDs.data.ok, true);

  const testOai = await apiJson<{ ok: boolean; reply: string }>('/api/settings/test-llm', {
    method: 'POST',
    token: laptopToken,
    body: { provider: 'openai' },
  });
  assert.equal(testOai.status, 200);
  assert.equal(testOai.data.ok, true);

  // Start a speaking session on Phone
  const created = await apiJson<{
    session: { id: string; status: string };
    messages: Array<{ role: string; content: string }>;
  }>('/api/sessions', {
    method: 'POST',
    token: phoneToken,
    body: { scenarioId: 'daily-free-talk', englishLevel: 'intermediate' },
  });
  assert.equal(created.status, 201);
  assert.equal(created.data.session.status, 'active');
  assert.equal(created.data.messages.length, 1);
  const sessionId = created.data.session.id;

  // Verify Laptop immediately sees the exact same active session (multi-device sync!)
  const activeOnLaptop = await apiJson<{
    session: { id: string; status: string } | null;
    messages: Array<{ content: string }>;
  }>('/api/sessions/active', { token: laptopToken });
  assert.equal(activeOnLaptop.status, 200);
  assert.equal(activeOnLaptop.data.session?.id, sessionId);
  assert.equal(activeOnLaptop.data.messages.length, 1);

  // Turn 1: Send mixed English+Chinese utterance while forcing mock LLM to try replying in Chinese
  llmCallLog = [];
  forceChineseReplyOnce = true;
  const turn1 = await apiJson<{
    userMessage: { hasChinese: boolean; chineseSegments: string[] };
    assistantMessage: { content: string; englishGuardRewritten: boolean };
    chineseNote: { id: string; chineseSegments: string[]; tutorContext: string } | null;
  }>(`/api/sessions/${sessionId}/messages`, {
    method: 'POST',
    token: laptopToken,
    body: { text: 'Today I am very tired because 加班太累了.' },
  });
  assert.equal(turn1.status, 200);
  assert.equal(turn1.data.userMessage.hasChinese, true);
  assert.deepEqual(turn1.data.userMessage.chineseSegments, ['加班太累了']);
  assert.ok(turn1.data.chineseNote?.id, 'Chinese utterance should be auto-saved to chinese_notes');
  assert.ok(turn1.data.chineseNote!.tutorContext.length > 0, 'Tutor context should be captured');

  // Strict English-only verification: Layer-3 guard MUST have rewritten the Chinese attempt into pure English!
  assert.equal(turn1.data.assistantMessage.englishGuardRewritten, true);
  assert.equal(
    containsChinese(turn1.data.assistantMessage.content),
    false,
    `Tutor reply must NEVER contain Chinese, got: ${turn1.data.assistantMessage.content}`
  );

  // Verify session is STILL active (only explicit user exit closes it!)
  const stillActive = await apiJson<{ session: { id: string } | null; messages: unknown[] }>(
    '/api/sessions/active',
    { token: phoneToken }
  );
  assert.equal(stillActive.data.session?.id, sessionId);
  assert.equal(stillActive.data.messages.length, 3);

  // Verify another user CANNOT access learner1's session (data isolation)
  const reg2 = await apiJson<{ token: string }>('/api/auth/register', {
    method: 'POST',
    body: { username: 'otheruser', password: 'password123' },
  });
  const forbiddenCheck = await apiJson<{ error: string }>(`/api/sessions/${sessionId}`, {
    token: reg2.data.token,
  });
  assert.equal(forbiddenCheck.status, 404);

  // Explicitly end session on Phone -> generates full report + enriches Chinese notes
  const ended = await apiJson<{
    status: string;
    report: {
      overall_score: number;
      pronunciation_issues: unknown[];
      expression_improvements: unknown[];
      chinese_reviews: Array<{ suggested_english: string }>;
    };
  }>(`/api/sessions/${sessionId}/end`, {
    method: 'POST',
    token: phoneToken,
  });
  assert.equal(ended.status, 200);
  assert.equal(ended.data.status, 'completed');
  assert.equal(ended.data.report.overall_score, 84);
  assert.equal(ended.data.report.pronunciation_issues.length, 1);
  assert.equal(ended.data.report.expression_improvements.length, 1);
  assert.equal(ended.data.report.chinese_reviews.length, 1);

  // Active session should now be null across devices
  const afterEndActive = await apiJson<{ session: null }>('/api/sessions/active', {
    token: laptopToken,
  });
  assert.equal(afterEndActive.data.session, null);

  // Verify Chinese Review Notebook has the saved Chinese note WITH enriched English expression
  const notesRes = await apiJson<{
    notes: Array<{ id: string; suggestedEnglish: string; keyPhrases: string[]; mastered: boolean }>;
    stats: { total: number; pending: number; mastered: number };
  }>('/api/notes?status=pending', { token: laptopToken });
  assert.equal(notesRes.status, 200);
  assert.equal(notesRes.data.stats.total, 1);
  assert.equal(notesRes.data.stats.pending, 1);
  assert.ok(notesRes.data.notes[0].suggestedEnglish.includes('work overtime'));

  // Mark Chinese note as mastered and verify stats update
  const noteId = notesRes.data.notes[0].id;
  const patchRes = await apiJson<{ ok: boolean; mastered: boolean }>(`/api/notes/${noteId}`, {
    method: 'PATCH',
    token: phoneToken,
    body: { mastered: true },
  });
  assert.equal(patchRes.status, 200);
  assert.equal(patchRes.data.mastered, true);

  const masteredNotes = await apiJson<{ stats: { mastered: number; pending: number } }>(
    '/api/notes?status=mastered',
    { token: laptopToken }
  );
  assert.equal(masteredNotes.data.stats.mastered, 1);
  assert.equal(masteredNotes.data.stats.pending, 0);

  // Verify full session detail returns both transcript & report
  const detail = await apiJson<{
    session: { status: string };
    messages: unknown[];
    report: { overall_score: number };
  }>(`/api/sessions/${sessionId}`, { token: laptopToken });
  assert.equal(detail.status, 200);
  assert.equal(detail.data.session.status, 'completed');
  assert.equal(detail.data.messages.length, 3);
  assert.equal(detail.data.report.overall_score, 84);
});

test('3. Concurrent multi-session management: parallel active sessions, rename, and strict 1-to-1 report isolation', async () => {
  const loginRes = await apiJson<{ token: string }>('/api/auth/login', {
    method: 'POST',
    body: { username: 'learner1', password: 'password123' },
  });
  const token = loginRes.data.token;

  // Start Session A (Work) - keep active!
  const sA = await apiJson<{ session: { id: string; title: string; status: string } }>('/api/sessions', {
    method: 'POST',
    token,
    body: { scenarioId: 'work-standup', title: '周五站会沟通' },
  });
  assert.equal(sA.status, 201);
  assert.equal(sA.data.session.title, '周五站会沟通');

  // Start Session B (Cafe) WITHOUT ending Session A!
  const sB = await apiJson<{ session: { id: string; title: string; status: string } }>('/api/sessions', {
    method: 'POST',
    token,
    body: { scenarioId: 'coffee-dining' },
  });
  assert.equal(sB.status, 201);

  // Start Session C with SAME scenario as Session B -> auto-numbered title to prevent confusion!
  const sC = await apiJson<{ session: { id: string; title: string; status: string } }>('/api/sessions', {
    method: 'POST',
    token,
    body: { scenarioId: 'coffee-dining' },
  });
  assert.equal(sC.status, 201);
  assert.ok(sC.data.session.title.includes('#2'), `Expected auto-numbered title, got: ${sC.data.session.title}`);

  // Rename Session B cleanly
  const renamedB = await apiJson<{ ok: boolean; title: string }>(`/api/sessions/${sB.data.session.id}`, {
    method: 'PATCH',
    token,
    body: { title: '下午点冰美式' },
  });
  assert.equal(renamedB.status, 200);
  assert.equal(renamedB.data.title, '下午点冰美式');

  // Talk in Session A AND Session B concurrently
  await apiJson(`/api/sessions/${sA.data.session.id}/messages`, {
    method: 'POST',
    token,
    body: { text: 'Sorry, our 项目延期了.' },
  });
  await apiJson(`/api/sessions/${sB.data.session.id}/messages`, {
    method: 'POST',
    token,
    body: { text: 'I want a latte, 去冰半糖 please.' },
  });

  // Verify ALL THREE sessions are simultaneously active in list
  const listBefore = await apiJson<{
    sessions: Array<{ id: string; status: string; title: string; lastMessagePreview: string; userTurnCount: number }>;
  }>('/api/sessions', { token });
  const activeIds = listBefore.data.sessions.filter((x) => x.status === 'active').map((x) => x.id);
  assert.ok(activeIds.includes(sA.data.session.id));
  assert.ok(activeIds.includes(sB.data.session.id));
  assert.ok(activeIds.includes(sC.data.session.id));

  // End ONLY Session B -> generates B's report while A & C remain untouched and active!
  const endB = await apiJson<{ status: string; report: { overall_score: number; summary: string } }>(
    `/api/sessions/${sB.data.session.id}/end`,
    { method: 'POST', token }
  );
  assert.equal(endB.status, 200);
  assert.equal(endB.data.report.overall_score, 91);
  assert.ok(endB.data.report.summary.includes('下午点冰美式'));
  assert.ok(endB.data.report.summary.includes('点咖啡'));

  // Session A MUST still be active, have NO report, and still accept new turns!
  const detailAStillActive = await apiJson<{
    session: { status: string };
    messages: Array<{ content: string }>;
    report: unknown;
  }>(`/api/sessions/${sA.data.session.id}`, { token });
  assert.equal(detailAStillActive.data.session.status, 'active');
  assert.equal(detailAStillActive.data.report, null);
  assert.ok(!detailAStillActive.data.messages.some((m) => m.content.includes('去冰半糖')));

  const extraTurnA = await apiJson(`/api/sessions/${sA.data.session.id}/messages`, {
    method: 'POST',
    token,
    body: { text: 'We will finish it by next Monday.' },
  });
  assert.equal(extraTurnA.status, 200);

  // Now end Session A -> gets its OWN report without touching Session B's report!
  const endA = await apiJson<{ status: string; report: { overall_score: number; summary: string } }>(
    `/api/sessions/${sA.data.session.id}/end`,
    { method: 'POST', token }
  );
  assert.equal(endA.status, 200);
  assert.equal(endA.data.report.overall_score, 78);
  assert.ok(endA.data.report.summary.includes('周五站会沟通'));
  assert.ok(endA.data.report.summary.includes('职场进度'));

  // Re-fetch BOTH Session A and Session B details and confirm strict 1-to-1 isolation!
  const finalA = await apiJson<{
    session: { id: string; title: string };
    messages: Array<{ content: string }>;
    report: { overall_score: number; summary: string; _meta: { sessionId: string } };
    chineseNotes: Array<{ fullUtterance: string; suggestedEnglish: string }>;
  }>(`/api/sessions/${sA.data.session.id}`, { token });

  const finalB = await apiJson<{
    session: { id: string; title: string };
    messages: Array<{ content: string }>;
    report: { overall_score: number; summary: string; _meta: { sessionId: string } };
    chineseNotes: Array<{ fullUtterance: string; suggestedEnglish: string }>;
  }>(`/api/sessions/${sB.data.session.id}`, { token });

  assert.equal(finalA.data.report._meta.sessionId, sA.data.session.id);
  assert.equal(finalA.data.report.overall_score, 78);
  assert.equal(finalA.data.chineseNotes.length, 1);
  assert.ok(finalA.data.chineseNotes[0].suggestedEnglish.includes('delayed'));

  assert.equal(finalB.data.report._meta.sessionId, sB.data.session.id);
  assert.equal(finalB.data.report.overall_score, 91);
  assert.equal(finalB.data.chineseNotes.length, 1);
  assert.ok(finalB.data.chineseNotes[0].suggestedEnglish.includes('no ice'));
});
