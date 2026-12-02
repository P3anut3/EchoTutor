import { DatabaseSync } from 'node:sqlite';
import { config } from './config.js';

export const db = new DatabaseSync(config.dbPath);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS auth_tokens (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    device_label TEXT,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS user_settings (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    active_provider TEXT NOT NULL DEFAULT 'deepseek',
    providers_json TEXT NOT NULL,
    stt_mode TEXT NOT NULL DEFAULT 'local-whisper',
    stt_config_json TEXT NOT NULL,
    tts_mode TEXT NOT NULL DEFAULT 'edge-tts',
    tts_voice TEXT NOT NULL DEFAULT 'en-US-AriaNeural',
    tts_rate TEXT NOT NULL DEFAULT '+0%',
    tts_config_json TEXT NOT NULL,
    english_level TEXT NOT NULL DEFAULT 'intermediate',
    auto_play_audio INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    scenario_id TEXT NOT NULL,
    scenario_prompt TEXT NOT NULL,
    english_level TEXT NOT NULL,
    provider_used TEXT NOT NULL,
    model_used TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    started_at TEXT NOT NULL,
    ended_at TEXT,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_sessions_user_updated ON sessions(user_id, updated_at DESC);

  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    audio_file TEXT,
    has_chinese INTEGER NOT NULL DEFAULT 0,
    chinese_segments_json TEXT,
    stt_meta_json TEXT,
    english_guard_rewritten INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_messages_session_created ON messages(session_id, created_at ASC);

  CREATE TABLE IF NOT EXISTS chinese_notes (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    chinese_segments_json TEXT NOT NULL,
    full_utterance TEXT NOT NULL,
    tutor_context TEXT,
    suggested_english TEXT,
    key_phrases_json TEXT,
    explanation TEXT,
    mastered INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_notes_user_created ON chinese_notes(user_id, created_at DESC);

  CREATE TABLE IF NOT EXISTS session_reports (
    session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider_used TEXT NOT NULL,
    model_used TEXT NOT NULL,
    report_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
`);

export interface ProviderProfile {
  baseUrl: string;
  apiKeyEnc: string;
  model: string;
}

export interface ProvidersMap {
  deepseek: ProviderProfile;
  openai: ProviderProfile;
  gemini: ProviderProfile;
  custom: ProviderProfile;
}

export interface SttConfig {
  localModel: string;
  apiBaseUrl: string;
  apiKeyEnc: string;
  apiModel: string;
}

export interface TtsConfig {
  apiBaseUrl: string;
  apiKeyEnc: string;
  apiModel: string;
  apiVoice: string;
}

export interface UserSettingsRow {
  user_id: string;
  active_provider: 'deepseek' | 'openai' | 'gemini' | 'custom';
  providers_json: string;
  stt_mode: 'local-whisper' | 'whisper-api' | 'browser';
  stt_config_json: string;
  tts_mode: 'edge-tts' | 'openai-tts' | 'browser';
  tts_voice: string;
  tts_rate: string;
  tts_config_json: string;
  english_level: 'beginner' | 'intermediate' | 'advanced';
  auto_play_audio: number;
  updated_at: string;
}

export function defaultProviders(): ProvidersMap {
  return {
    deepseek: {
      baseUrl: 'https://api.deepseek.com/v1',
      apiKeyEnc: '',
      model: 'deepseek-chat',
    },
    openai: {
      baseUrl: 'https://api.openai.com/v1',
      apiKeyEnc: '',
      model: 'gpt-4o-mini',
    },
    gemini: {
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
      apiKeyEnc: '',
      model: 'gemini-4-hydrogen',
    },
    custom: {
      baseUrl: '',
      apiKeyEnc: '',
      model: '',
    },
  };
}

export function defaultSttConfig(): SttConfig {
  return {
    localModel: config.defaultWhisperModel,
    apiBaseUrl: 'https://api.openai.com/v1',
    apiKeyEnc: '',
    apiModel: 'whisper-1',
  };
}

export function defaultTtsConfig(): TtsConfig {
  return {
    apiBaseUrl: 'https://api.openai.com/v1',
    apiKeyEnc: '',
    apiModel: 'tts-1',
    apiVoice: 'alloy',
  };
}

export function ensureUserSettings(userId: string): UserSettingsRow {
  const existing = db
    .prepare('SELECT * FROM user_settings WHERE user_id = ?')
    .get(userId) as unknown as UserSettingsRow | undefined;

  if (existing) {
    return { ...existing };
  }

  const now = new Date().toISOString();
  const row: UserSettingsRow = {
    user_id: userId,
    active_provider: 'deepseek',
    providers_json: JSON.stringify(defaultProviders()),
    stt_mode: 'local-whisper',
    stt_config_json: JSON.stringify(defaultSttConfig()),
    tts_mode: 'edge-tts',
    tts_voice: 'en-US-AriaNeural',
    tts_rate: '+0%',
    tts_config_json: JSON.stringify(defaultTtsConfig()),
    english_level: 'intermediate',
    auto_play_audio: 1,
    updated_at: now,
  };

  db.prepare(`
    INSERT INTO user_settings (
      user_id, active_provider, providers_json, stt_mode, stt_config_json,
      tts_mode, tts_voice, tts_rate, tts_config_json, english_level, auto_play_audio, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    row.user_id,
    row.active_provider,
    row.providers_json,
    row.stt_mode,
    row.stt_config_json,
    row.tts_mode,
    row.tts_voice,
    row.tts_rate,
    row.tts_config_json,
    row.english_level,
    row.auto_play_audio,
    row.updated_at
  );

  return row;
}

export function nowIso(): string {
  return new Date().toISOString();
}
