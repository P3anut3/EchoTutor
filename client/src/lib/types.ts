export interface User {
  id: string;
  username: string;
}

export interface ProviderSettingView {
  baseUrl: string;
  model: string;
  hasApiKey: boolean;
  apiKeyMasked: string;
}

export interface ScenarioPreset {
  id: string;
  name: string;
  englishName: string;
  description: string;
  emoji: string;
  prompt: string;
}

export interface VoiceOption {
  id: string;
  label: string;
  accent: string;
  gender: string;
}

export interface WhisperStatus {
  state: 'idle' | 'loading' | 'ready' | 'error';
  model: string;
  progress: number;
  message: string;
}

export interface UserSettings {
  activeProvider: 'deepseek' | 'openai' | 'gemini' | 'custom';
  providers: {
    deepseek: ProviderSettingView;
    openai: ProviderSettingView;
    gemini: ProviderSettingView;
    custom: ProviderSettingView;
  };
  sttMode: 'local-whisper' | 'whisper-api' | 'browser';
  sttConfig: {
    localModel: string;
    apiBaseUrl: string;
    apiModel: string;
    hasApiKey: boolean;
    apiKeyMasked: string;
  };
  ttsMode: 'edge-tts' | 'openai-tts' | 'browser';
  ttsVoice: string;
  ttsRate: string;
  ttsConfig: {
    apiBaseUrl: string;
    apiModel: string;
    apiVoice: string;
    hasApiKey: boolean;
    apiKeyMasked: string;
  };
  englishLevel: 'beginner' | 'intermediate' | 'advanced';
  autoPlayAudio: boolean;
  updatedAt: string;
  meta: {
    voices: VoiceOption[];
    scenarios: ScenarioPreset[];
    whisperStatus: WhisperStatus;
  };
}

export interface SessionInfo {
  id: string;
  title: string;
  scenarioId: string;
  scenarioPrompt?: string;
  englishLevel: 'beginner' | 'intermediate' | 'advanced';
  providerUsed: string;
  modelUsed: string;
  status: 'active' | 'analyzing' | 'completed';
  startedAt: string;
  endedAt: string | null;
  updatedAt: string;
  messageCount?: number;
  userTurnCount?: number;
  chineseCount?: number;
  lastMessagePreview?: string;
  hasReport?: boolean;
  overallScore?: number | null;
  reportSummary?: string | null;
}

export interface ChatMessageItem {
  id: string;
  sessionId: string;
  role: 'user' | 'assistant';
  content: string;
  audioFile: string | null;
  hasChinese: boolean;
  chineseSegments: string[];
  sttMeta: {
    engine?: string;
    model?: string;
    language?: string;
    durationSec?: number;
    lowConfidenceWords?: Array<{ word: string; probability?: number }>;
  } | null;
  englishGuardRewritten: boolean;
  createdAt: string;
}

export interface ChineseNoteItem {
  id: string;
  sessionId: string;
  sessionTitle?: string;
  sessionStatus?: string;
  messageId: string;
  chineseSegments: string[];
  fullUtterance: string;
  tutorContext: string;
  suggestedEnglish: string;
  keyPhrases: string[];
  explanation: string;
  mastered: boolean;
  createdAt: string;
  updatedAt: string;
}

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
  _meta?: {
    sessionId?: string;
    providerUsed: string;
    modelUsed: string;
    createdAt: string;
  };
}
