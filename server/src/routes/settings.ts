import { Router } from 'express';
import { db, nowIso, type ProvidersMap, type SttConfig, type TtsConfig } from '../db.js';
import { decryptSecret, encryptSecret, maskSecret } from '../crypto.js';
import { requireAuth, type AuthedRequest } from '../middleware/auth.js';
import { resolveUserSettings } from '../services/userConfig.js';
import { fetchAvailableModels, testLlmConnection } from '../services/llm.js';
import { EDGE_ENGLISH_VOICES } from '../services/tts.js';
import { SCENARIOS } from '../services/scenarios.js';
import { getLocalWhisperStatus, preloadLocalWhisper } from '../services/stt.js';

export const settingsRouter = Router();
settingsRouter.use(requireAuth);

function serializeSettings(userId: string) {
  const resolved = resolveUserSettings(userId);
  const maskProvider = (p: { baseUrl: string; apiKeyEnc: string; model: string }) => {
    const plain = decryptSecret(p.apiKeyEnc);
    return {
      baseUrl: p.baseUrl,
      model: p.model,
      hasApiKey: Boolean(plain),
      apiKeyMasked: maskSecret(plain),
    };
  };

  const sttPlainKey = decryptSecret(resolved.sttConfig.apiKeyEnc);
  const ttsPlainKey = decryptSecret(resolved.ttsConfig.apiKeyEnc);

  return {
    activeProvider: resolved.row.active_provider,
    providers: {
      deepseek: maskProvider(resolved.providers.deepseek),
      openai: maskProvider(resolved.providers.openai),
      gemini: maskProvider(resolved.providers.gemini),
      custom: maskProvider(resolved.providers.custom),
    },
    sttMode: resolved.row.stt_mode,
    sttConfig: {
      localModel: resolved.sttConfig.localModel,
      apiBaseUrl: resolved.sttConfig.apiBaseUrl,
      apiModel: resolved.sttConfig.apiModel,
      hasApiKey: Boolean(sttPlainKey),
      apiKeyMasked: maskSecret(sttPlainKey),
    },
    ttsMode: resolved.row.tts_mode,
    ttsVoice: resolved.row.tts_voice,
    ttsRate: resolved.row.tts_rate,
    ttsConfig: {
      apiBaseUrl: resolved.ttsConfig.apiBaseUrl,
      apiModel: resolved.ttsConfig.apiModel,
      apiVoice: resolved.ttsConfig.apiVoice,
      hasApiKey: Boolean(ttsPlainKey),
      apiKeyMasked: maskSecret(ttsPlainKey),
    },
    englishLevel: resolved.row.english_level,
    autoPlayAudio: Boolean(resolved.row.auto_play_audio),
    updatedAt: resolved.row.updated_at,
    meta: {
      voices: EDGE_ENGLISH_VOICES,
      scenarios: SCENARIOS,
      whisperStatus: getLocalWhisperStatus(),
    },
  };
}

settingsRouter.get('/', (req: AuthedRequest, res) => {
  res.json(serializeSettings(req.user!.id));
});

settingsRouter.put('/', (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const current = resolveUserSettings(userId);
  const body = req.body || {};

  const activeProvider = ['deepseek', 'openai', 'gemini', 'custom'].includes(body.activeProvider)
    ? body.activeProvider
    : current.row.active_provider;

  const updatedProviders: ProvidersMap = { ...current.providers };
  for (const key of ['deepseek', 'openai', 'gemini', 'custom'] as const) {
    const incoming = body.providers?.[key];
    if (incoming && typeof incoming === 'object') {
      const next = { ...updatedProviders[key] };
      if (typeof incoming.baseUrl === 'string') next.baseUrl = incoming.baseUrl.trim();
      if (typeof incoming.model === 'string') next.model = incoming.model.trim();
      if (typeof incoming.apiKey === 'string') {
        const trimmed = incoming.apiKey.trim();
        if (trimmed === '__CLEAR__') {
          next.apiKeyEnc = '';
        } else if (trimmed.length > 0) {
          next.apiKeyEnc = encryptSecret(trimmed);
        }
      }
      updatedProviders[key] = next;
    }
  }

  const sttMode = ['local-whisper', 'whisper-api', 'browser'].includes(body.sttMode)
    ? body.sttMode
    : current.row.stt_mode;

  const updatedSttConfig: SttConfig = { ...current.sttConfig };
  if (body.sttConfig && typeof body.sttConfig === 'object') {
    if (typeof body.sttConfig.localModel === 'string' && body.sttConfig.localModel.trim()) {
      updatedSttConfig.localModel = body.sttConfig.localModel.trim();
    }
    if (typeof body.sttConfig.apiBaseUrl === 'string') {
      updatedSttConfig.apiBaseUrl = body.sttConfig.apiBaseUrl.trim();
    }
    if (typeof body.sttConfig.apiModel === 'string') {
      updatedSttConfig.apiModel = body.sttConfig.apiModel.trim();
    }
    if (typeof body.sttConfig.apiKey === 'string') {
      const trimmed = body.sttConfig.apiKey.trim();
      if (trimmed === '__CLEAR__') updatedSttConfig.apiKeyEnc = '';
      else if (trimmed.length > 0) updatedSttConfig.apiKeyEnc = encryptSecret(trimmed);
    }
  }

  const ttsMode = ['edge-tts', 'openai-tts', 'browser'].includes(body.ttsMode)
    ? body.ttsMode
    : current.row.tts_mode;
  const ttsVoice =
    typeof body.ttsVoice === 'string' && body.ttsVoice.trim()
      ? body.ttsVoice.trim()
      : current.row.tts_voice;
  const ttsRate =
    typeof body.ttsRate === 'string' && /^[+-]\d{1,2}%$/.test(body.ttsRate.trim())
      ? body.ttsRate.trim()
      : current.row.tts_rate;

  const updatedTtsConfig: TtsConfig = { ...current.ttsConfig };
  if (body.ttsConfig && typeof body.ttsConfig === 'object') {
    if (typeof body.ttsConfig.apiBaseUrl === 'string') {
      updatedTtsConfig.apiBaseUrl = body.ttsConfig.apiBaseUrl.trim();
    }
    if (typeof body.ttsConfig.apiModel === 'string') {
      updatedTtsConfig.apiModel = body.ttsConfig.apiModel.trim();
    }
    if (typeof body.ttsConfig.apiVoice === 'string') {
      updatedTtsConfig.apiVoice = body.ttsConfig.apiVoice.trim();
    }
    if (typeof body.ttsConfig.apiKey === 'string') {
      const trimmed = body.ttsConfig.apiKey.trim();
      if (trimmed === '__CLEAR__') updatedTtsConfig.apiKeyEnc = '';
      else if (trimmed.length > 0) updatedTtsConfig.apiKeyEnc = encryptSecret(trimmed);
    }
  }

  const englishLevel = ['beginner', 'intermediate', 'advanced'].includes(body.englishLevel)
    ? body.englishLevel
    : current.row.english_level;

  const autoPlayAudio =
    typeof body.autoPlayAudio === 'boolean'
      ? body.autoPlayAudio
        ? 1
        : 0
      : current.row.auto_play_audio;

  db.prepare(`
    UPDATE user_settings
    SET active_provider = ?,
        providers_json = ?,
        stt_mode = ?,
        stt_config_json = ?,
        tts_mode = ?,
        tts_voice = ?,
        tts_rate = ?,
        tts_config_json = ?,
        english_level = ?,
        auto_play_audio = ?,
        updated_at = ?
    WHERE user_id = ?
  `).run(
    activeProvider,
    JSON.stringify(updatedProviders),
    sttMode,
    JSON.stringify(updatedSttConfig),
    ttsMode,
    ttsVoice,
    ttsRate,
    JSON.stringify(updatedTtsConfig),
    englishLevel,
    autoPlayAudio,
    nowIso(),
    userId
  );

  res.json(serializeSettings(userId));
});

settingsRouter.post('/test-llm', async (req: AuthedRequest, res) => {
  try {
    const resolved = resolveUserSettings(req.user!.id);
    const providerKey = ['deepseek', 'openai', 'gemini', 'custom'].includes(req.body?.provider)
      ? (req.body.provider as 'deepseek' | 'openai' | 'gemini' | 'custom')
      : resolved.row.active_provider;

    const savedProfile = resolved.providers[providerKey];
    const baseUrl =
      typeof req.body?.baseUrl === 'string' && req.body.baseUrl.trim()
        ? req.body.baseUrl.trim()
        : savedProfile.baseUrl;
    const model =
      typeof req.body?.model === 'string' && req.body.model.trim()
        ? req.body.model.trim()
        : savedProfile.model;
    const apiKey =
      typeof req.body?.apiKey === 'string' && req.body.apiKey.trim()
        ? req.body.apiKey.trim()
        : decryptSecret(savedProfile.apiKeyEnc);

    const result = await testLlmConnection({
      provider: providerKey,
      baseUrl,
      apiKey,
      model,
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : '连接测试失败',
    });
  }
});

settingsRouter.post('/list-models', async (req: AuthedRequest, res) => {
  try {
    const resolved = resolveUserSettings(req.user!.id);
    const providerKey = ['deepseek', 'openai', 'gemini', 'custom'].includes(req.body?.provider)
      ? (req.body.provider as 'deepseek' | 'openai' | 'gemini' | 'custom')
      : resolved.row.active_provider;

    const savedProfile = resolved.providers[providerKey];
    const baseUrl =
      typeof req.body?.baseUrl === 'string' && req.body.baseUrl.trim()
        ? req.body.baseUrl.trim()
        : savedProfile.baseUrl;
    const apiKey =
      typeof req.body?.apiKey === 'string' && req.body.apiKey.trim()
        ? req.body.apiKey.trim()
        : decryptSecret(savedProfile.apiKeyEnc);

    const models = await fetchAvailableModels({ baseUrl, apiKey });
    res.json({ models });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : '拉取模型列表失败',
    });
  }
});

settingsRouter.get('/stt-status', (_req, res) => {
  res.json(getLocalWhisperStatus());
});

settingsRouter.post('/preload-whisper', (req: AuthedRequest, res) => {
  const resolved = resolveUserSettings(req.user!.id);
  const modelName =
    typeof req.body?.model === 'string' && req.body.model.trim()
      ? req.body.model.trim()
      : resolved.sttConfig.localModel;

  // Trigger download asynchronously and immediately return current status
  void preloadLocalWhisper(modelName).catch((err) => {
    console.warn('[Whisper Preload]', err instanceof Error ? err.message : err);
  });

  res.json(getLocalWhisperStatus());
});
