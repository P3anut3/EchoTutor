import type {
  ChatMessageItem,
  ChineseNoteItem,
  SessionInfo,
  SessionReport,
  User,
  UserSettings,
  WhisperStatus,
} from './types';

const TOKEN_KEY = 'echotutor_auth_token';

export function getStoredToken(): string {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setStoredToken(token: string): void {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export function getAudioUrl(filename: string | null): string {
  if (!filename) return '';
  const token = encodeURIComponent(getStoredToken());
  return `/api/audio/${encodeURIComponent(filename)}?token=${token}`;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers);
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!(options.body instanceof FormData) && options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, { ...options, headers });
  if (res.status === 401) {
    setStoredToken('');
    window.dispatchEvent(new CustomEvent('echotutor:unauthorized'));
  }

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.error || `请求失败 (HTTP ${res.status})`);
    }
    return data as T;
  }

  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `请求失败 (HTTP ${res.status})`);
  }
  return (await res.text()) as unknown as T;
}

export const api = {
  authStatus: () => request<{ allowRegistration: boolean; hasUsers: boolean }>('/api/auth/status'),

  register: (username: string, password: string) =>
    request<{ token: string; user: User }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        username,
        password,
        deviceLabel: navigator.userAgent.includes('Mobile') ? 'Mobile' : 'Desktop',
      }),
    }),

  login: (username: string, password: string) =>
    request<{ token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        username,
        password,
        deviceLabel: navigator.userAgent.includes('Mobile') ? 'Mobile' : 'Desktop',
      }),
    }),

  me: () => request<{ user: User; allowRegistration: boolean }>('/api/auth/me'),

  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  getSettings: () => request<UserSettings>('/api/settings'),

  updateSettings: (payload: Record<string, unknown>) =>
    request<UserSettings>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  testLlm: (payload: { provider: string; baseUrl?: string; apiKey?: string; model?: string }) =>
    request<{ ok: boolean; reply?: string; latencyMs?: number; error?: string }>('/api/settings/test-llm', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  listModels: (payload: { provider: string; baseUrl?: string; apiKey?: string }) =>
    request<{ models: string[] }>('/api/settings/list-models', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getSttStatus: () => request<WhisperStatus>('/api/settings/stt-status'),

  preloadWhisper: (model?: string) =>
    request<WhisperStatus>('/api/settings/preload-whisper', {
      method: 'POST',
      body: JSON.stringify({ model }),
    }),

  listSessions: () => request<{ sessions: SessionInfo[] }>('/api/sessions'),

  getActiveSession: () =>
    request<{ session: SessionInfo | null; messages: ChatMessageItem[] }>('/api/sessions/active'),

  createSession: (payload: { scenarioId: string; customTopic?: string; title?: string; englishLevel?: string }) =>
    request<{ session: SessionInfo; messages: ChatMessageItem[] }>('/api/sessions', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  renameSession: (sessionId: string, title: string) =>
    request<{ ok: boolean; id: string; title: string; updatedAt: string }>(
      `/api/sessions/${encodeURIComponent(sessionId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ title }),
      }
    ),

  getSessionDetail: (id: string) =>
    request<{
      session: SessionInfo;
      messages: ChatMessageItem[];
      report: SessionReport | null;
      chineseNotes: ChineseNoteItem[];
    }>(`/api/sessions/${encodeURIComponent(id)}`),

  sendTextMessage: (sessionId: string, text: string, sttEngine?: string) =>
    request<{
      userMessage: ChatMessageItem;
      assistantMessage: ChatMessageItem;
      chineseNote: ChineseNoteItem | null;
    }>(`/api/sessions/${encodeURIComponent(sessionId)}/messages`, {
      method: 'POST',
      body: JSON.stringify({ text, sttEngine }),
    }),

  sendVoiceMessage: (sessionId: string, audioBlob: Blob, filename: string, textOverride?: string) => {
    const form = new FormData();
    form.append('audio', audioBlob, filename);
    if (textOverride) {
      form.append('text', textOverride);
      form.append('sttEngine', 'browser');
    }
    return request<{
      userMessage: ChatMessageItem;
      assistantMessage: ChatMessageItem;
      chineseNote: ChineseNoteItem | null;
    }>(`/api/sessions/${encodeURIComponent(sessionId)}/messages`, {
      method: 'POST',
      body: form,
    });
  },

  endSession: (sessionId: string) =>
    request<{
      sessionId: string;
      status: 'completed';
      endedAt: string;
      report: SessionReport | null;
      reportError: string | null;
    }>(`/api/sessions/${encodeURIComponent(sessionId)}/end`, {
      method: 'POST',
    }),

  regenerateReport: (sessionId: string) =>
    request<{ report: SessionReport }>(`/api/sessions/${encodeURIComponent(sessionId)}/regenerate-report`, {
      method: 'POST',
    }),

  deleteSession: (sessionId: string) =>
    request<{ ok: boolean }>(`/api/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'DELETE',
    }),

  listNotes: (params?: { status?: 'all' | 'pending' | 'mastered'; q?: string }) => {
    const query = new URLSearchParams();
    if (params?.status) query.set('status', params.status);
    if (params?.q) query.set('q', params.q);
    const qs = query.toString();
    return request<{
      notes: ChineseNoteItem[];
      stats: { total: number; mastered: number; pending: number };
    }>(`/api/notes${qs ? `?${qs}` : ''}`);
  },

  updateNote: (id: string, payload: { mastered?: boolean; suggestedEnglish?: string; explanation?: string }) =>
    request<{ ok: boolean; id: string; mastered: boolean }>(`/api/notes/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  enrichNote: (id: string) =>
    request<{
      id: string;
      suggestedEnglish: string;
      keyPhrases: string[];
      explanation: string;
      updatedAt: string;
    }>(`/api/notes/${encodeURIComponent(id)}/enrich`, {
      method: 'POST',
    }),

  deleteNote: (id: string) =>
    request<{ ok: boolean }>(`/api/notes/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  speakEphemeral: async (text: string): Promise<Blob> => {
    const token = getStoredToken();
    const res = await fetch('/api/audio/speak', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ text }),
    });
    if (!res.ok) {
      throw new Error('语音合成失败');
    }
    return res.blob();
  },
};
