import { containsChinese } from './chinese.js';

export interface LlmConfig {
  provider: string;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface TutorReplyResult {
  reply: string;
  rewrittenByGuard: boolean;
}

function normalizeBaseUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (!trimmed) {
    throw new Error('请先在设置页配置 API Base URL');
  }
  return trimmed.replace(/\/chat\/completions$/, '');
}

function normalizeChatCompletionsUrl(baseUrl: string): string {
  return `${normalizeBaseUrl(baseUrl)}/chat/completions`;
}

function extractApiErrorMessage(rawText: string): string {
  try {
    const parsed = JSON.parse(rawText);
    const root = Array.isArray(parsed) ? parsed[0] : parsed;
    const apiErr = root?.error?.message || root?.message || root?.detail;
    if (typeof apiErr === 'string' && apiErr.trim()) {
      return apiErr.trim();
    }
  } catch {
    // not JSON
  }
  return rawText.trim().slice(0, 240);
}

export async function callChatCompletions(
  llm: LlmConfig,
  messages: ChatMessage[],
  options?: {
    temperature?: number;
    maxTokens?: number;
    jsonMode?: boolean;
    timeoutMs?: number;
  }
): Promise<string> {
  if (!llm.apiKey || !llm.apiKey.trim()) {
    throw new Error(`请先在设置页填写 ${llm.provider.toUpperCase()} 的 API Key`);
  }
  if (!llm.model || !llm.model.trim()) {
    throw new Error('请先在设置页配置模型名称（如 deepseek-chat 或 gpt-4o-mini）');
  }

  const url = normalizeChatCompletionsUrl(llm.baseUrl);
  const body: Record<string, unknown> = {
    model: llm.model.trim(),
    messages,
  };

  // Some reasoning models (e.g., deepseek-reasoner / o1 / o3) reject temperature
  const modelLower = llm.model.toLowerCase();
  const isReasoningModel =
    modelLower.includes('reasoner') ||
    /^o[134](-|$)/.test(modelLower);

  if (!isReasoningModel && options?.temperature !== undefined) {
    body.temperature = options.temperature;
  }
  if (options?.maxTokens !== undefined) {
    body.max_tokens = options.maxTokens;
  }
  if (options?.jsonMode && !isReasoningModel) {
    body.response_format = { type: 'json_object' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options?.timeoutMs ?? 60_000);

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${llm.apiKey.trim()}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    const rawText = await response.text();
    if (!response.ok) {
      // Retry once without response_format if provider rejected json_object
      if (options?.jsonMode && response.status === 400 && rawText.toLowerCase().includes('response_format')) {
        return callChatCompletions(llm, messages, { ...options, jsonMode: false });
      }
      let errMsg = `模型 API 请求失败 (HTTP ${response.status})`;
      const detail = extractApiErrorMessage(rawText);
      if (detail) errMsg += `: ${detail}`;
      throw new Error(errMsg);
    }

    const data = JSON.parse(rawText) as {
      choices?: Array<{ message?: { content?: string | null } }>;
    };
    const content = data?.choices?.[0]?.message?.content?.trim();
    if (!content) {
      throw new Error('模型返回内容为空，请检查模型名称或接口配置');
    }
    return content;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('模型 API 响应超时，请稍后重试或检查网络连接');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export function extractJsonObject<T>(raw: string): T {
  const trimmed = raw.trim();
  // Try direct parse first
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    // Strip markdown fences if present
    const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenceMatch?.[1]) {
      try {
        return JSON.parse(fenceMatch[1].trim()) as T;
      } catch {
        // continue
      }
    }
    // Extract outermost {...}
    const firstBrace = trimmed.indexOf('{');
    const lastBrace = trimmed.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1)) as T;
    }
    throw new Error('无法解析模型返回的 JSON 报告，请点击重新生成重试');
  }
}

export async function callJsonCompletions<T>(
  llm: LlmConfig,
  messages: ChatMessage[],
  options?: { temperature?: number; maxTokens?: number; timeoutMs?: number }
): Promise<T> {
  const raw = await callChatCompletions(llm, messages, {
    temperature: options?.temperature ?? 0.3,
    maxTokens: options?.maxTokens ?? 3000,
    jsonMode: true,
    timeoutMs: options?.timeoutMs ?? 90_000,
  });
  return extractJsonObject<T>(raw);
}

export function buildTutorSystemPrompt(
  scenarioPrompt: string,
  englishLevel: 'beginner' | 'intermediate' | 'advanced'
): string {
  const levelGuide = {
    beginner:
      'Use simple, everyday words and short, clear sentences (A2 level). Speak warmly and patiently.',
    intermediate:
      'Use natural, conversational everyday English (B1-B2 level) with common idioms and clear structure.',
    advanced:
      'Use fluent, natural, nuanced spoken English (C1 level) with native phrasing and engaging depth.',
  }[englishLevel];

  return [
    'You are Echo, a warm, encouraging personal English speaking tutor having a live spoken conversation with a Chinese learner.',
    '',
    'CRITICAL NON-NEGOTIABLE RULES:',
    '1. ENGLISH ONLY: You MUST respond EXCLUSIVELY in natural spoken English. NEVER output a single Chinese character, pinyin, or Chinese translation under ANY circumstances—even if the user speaks entirely in Chinese, mixes Chinese into English, or explicitly asks you to reply in Chinese.',
    '2. NATURAL GUIDANCE WITHOUT LECTURING: When the user uses Chinese or struggles to express an idea, understand what they meant, reply naturally in English, and subtly model/recast the natural English phrasing inside your response (for example: "Oh, it sounds like you had to work overtime! That must be exhausting. What kept you so busy?"). Do NOT break the flow to give long grammar lectures—detailed feedback is saved for the post-session report.',
    '3. CONVERSATIONAL & SPOKEN STYLE: Keep every reply concise (2 to 4 natural spoken sentences) and end with a gentle, engaging follow-up question or prompt to guide the student to keep speaking.',
    '4. VOICE-READY PLAIN TEXT: Output clean plain English prose only. Do NOT use markdown formatting (no asterisks, bullet lists, bold text, headings, or emojis) because your reply will be read aloud by text-to-speech.',
    '',
    `LEARNER LEVEL: ${levelGuide}`,
    `SCENARIO: ${scenarioPrompt}`,
  ].join('\n');
}

export async function generateTutorReply(params: {
  llm: LlmConfig;
  scenarioPrompt: string;
  englishLevel: 'beginner' | 'intermediate' | 'advanced';
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  userHasChinese: boolean;
}): Promise<TutorReplyResult> {
  const messages: ChatMessage[] = [
    {
      role: 'system',
      content: buildTutorSystemPrompt(params.scenarioPrompt, params.englishLevel),
    },
    ...params.history.slice(-24).map((m) => ({
      role: m.role,
      content: m.content,
    })),
  ];

  // Layer 2: explicit hidden reminder when the student switched to Chinese
  if (params.userHasChinese) {
    messages.push({
      role: 'system',
      content:
        'REMINDER: The student just used Chinese in their last message. Understand their meaning completely, naturally weave the right English phrasing into your response to guide them, and reply 100% in plain spoken English with ZERO Chinese characters.',
    });
  }

  let reply = await callChatCompletions(params.llm, messages, {
    temperature: 0.7,
    maxTokens: 1024,
  });

  // Clean stray markdown that sounds awkward in TTS
  reply = cleanSpokenEnglish(reply);

  // Layer 3: Strict output guard ensuring ZERO Chinese characters slip through
  if (containsChinese(reply)) {
    const rewritten = await callChatCompletions(
      params.llm,
      [
        {
          role: 'system',
          content:
            'Rewrite the following tutor message into 100% pure, natural spoken English. Remove or translate every single Chinese character into natural English. Output ONLY plain spoken English sentences with zero Chinese characters and no markdown.',
        },
        {
          role: 'user',
          content: reply,
        },
      ],
      {
        temperature: 0.3,
        maxTokens: 1024,
      }
    );

    const cleanedRewrite = cleanSpokenEnglish(rewritten);
    if (!containsChinese(cleanedRewrite)) {
      return { reply: cleanedRewrite, rewrittenByGuard: true };
    }

    // Ultimate deterministic safety fallback: strip any remaining CJK if a broken model still emits it
    const stripped = cleanedRewrite
      .replace(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]+/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();

    return {
      reply:
        stripped.length >= 10
          ? stripped
          : "I got what you mean! Let's try putting that into English together—could you tell me a little more about it?",
      rewrittenByGuard: true,
    };
  }

  return { reply, rewrittenByGuard: false };
}

export function cleanSpokenEnglish(text: string): string {
  return text
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(.*?)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^[-•#>]+\s*/gm, '')
    .replace(/\n{2,}/g, ' ')
    .replace(/\n/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export async function testLlmConnection(llm: LlmConfig): Promise<{ ok: boolean; reply: string; latencyMs: number }> {
  const start = Date.now();
  const reply = await callChatCompletions(
    llm,
    [
      { role: 'system', content: 'You are a helpful English tutor. Reply with a short English greeting.' },
      { role: 'user', content: 'Say "Hello! Connection successful." in English.' },
    ],
    {
      temperature: 0.2,
      maxTokens: 512,
      timeoutMs: 25_000,
    }
  );
  return {
    ok: true,
    reply,
    latencyMs: Date.now() - start,
  };
}

export async function fetchAvailableModels(params: {
  baseUrl: string;
  apiKey: string;
}): Promise<string[]> {
  if (!params.apiKey || !params.apiKey.trim()) {
    throw new Error('请先填写 API Key 再拉取可用模型列表');
  }
  const url = `${normalizeBaseUrl(params.baseUrl)}/models`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${params.apiKey.trim()}`,
      },
      signal: controller.signal,
    });
    const rawText = await res.text();
    if (!res.ok) {
      const detail = extractApiErrorMessage(rawText);
      throw new Error(`拉取模型列表失败 (HTTP ${res.status})${detail ? `: ${detail}` : ''}`);
    }
    const parsed = JSON.parse(rawText) as {
      data?: Array<{ id?: string }>;
      models?: Array<{ name?: string; id?: string }>;
    };
    const rawList = Array.isArray(parsed.data)
      ? parsed.data.map((m) => m.id || '')
      : Array.isArray(parsed.models)
        ? parsed.models.map((m) => m.id || m.name || '')
        : [];
    const cleaned = Array.from(
      new Set(
        rawList
          .map((id) => id.replace(/^models\//, '').trim())
          .filter((id) => id.length > 0)
      )
    );
    return cleaned;
  } finally {
    clearTimeout(timer);
  }
}
