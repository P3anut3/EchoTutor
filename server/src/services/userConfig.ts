import {
  defaultProviders,
  defaultSttConfig,
  defaultTtsConfig,
  ensureUserSettings,
  type ProvidersMap,
  type SttConfig,
  type TtsConfig,
  type UserSettingsRow,
} from '../db.js';
import { decryptSecret } from '../crypto.js';
import type { LlmConfig } from './llm.js';

export interface ResolvedUserSettings {
  row: UserSettingsRow;
  providers: ProvidersMap;
  sttConfig: SttConfig;
  ttsConfig: TtsConfig;
  activeLlm: LlmConfig;
  openAiKey: string;
}

export function resolveUserSettings(userId: string): ResolvedUserSettings {
  const row = ensureUserSettings(userId);
  const providers: ProvidersMap = {
    ...defaultProviders(),
    ...safeJsonParse<Partial<ProvidersMap>>(row.providers_json, {}),
  };
  const sttConfig: SttConfig = {
    ...defaultSttConfig(),
    ...safeJsonParse<Partial<SttConfig>>(row.stt_config_json, {}),
  };
  const ttsConfig: TtsConfig = {
    ...defaultTtsConfig(),
    ...safeJsonParse<Partial<TtsConfig>>(row.tts_config_json, {}),
  };

  const activeKey = row.active_provider in providers ? row.active_provider : 'deepseek';
  const activeProfile = providers[activeKey];

  const activeLlm: LlmConfig = {
    provider: activeKey,
    baseUrl: activeProfile.baseUrl,
    apiKey: decryptSecret(activeProfile.apiKeyEnc),
    model: activeProfile.model,
  };

  const openAiKey = decryptSecret(providers.openai?.apiKeyEnc || '');

  return {
    row,
    providers,
    sttConfig,
    ttsConfig,
    activeLlm,
    openAiKey,
  };
}

function safeJsonParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}
