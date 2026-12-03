import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BookMarked,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  FileText,
  Layers,
  Loader2,
  LogOut,
  MessageSquare,
  Pencil,
  Play,
  Plus,
  Settings,
  Sparkles,
  X,
} from 'lucide-react';
import { api, getAudioUrl } from '../lib/api';
import { formatRelativeTime, playAudioUrl, speakWithBrowserTts, stopAllAudio } from '../lib/audio';
import type { ChatMessageItem, SessionInfo, UserSettings } from '../lib/types';
import { HighlightChinese } from '../components/HighlightChinese';
import { SpeakButton } from '../components/SpeakButton';
import { VoiceDock } from '../components/VoiceDock';

interface Props {
  settings: UserSettings;
  sessions: SessionInfo[];
  activeSession: SessionInfo | null;
  activeMessages: ChatMessageItem[];
  loadingSession: boolean;
  creatingNew: boolean;
  onStartNewView: () => void;
  onSelectActiveSession: (sessionId: string) => void;
  onOpenReport: (sessionId: string) => void;
  onSessionStarted: (session: SessionInfo, messages: ChatMessageItem[]) => void;
  onMessagesAppended: (
    sessionId: string,
    userMsg: ChatMessageItem,
    assistantMsg: ChatMessageItem,
    hadChineseNote: boolean
  ) => void;
  onSessionRenamed: (sessionId: string, title: string) => Promise<void>;
  onSessionCompleted: (sessionId: string) => void;
  onGoSettings: () => void;
}

const LEVELS: Array<{ id: 'beginner' | 'intermediate' | 'advanced'; label: string; desc: string }> = [
  { id: 'beginner', label: '入门 A2', desc: '词汇简单 · 句式短小清晰' },
  { id: 'intermediate', label: '日常 B1-B2', desc: '自然生活口语 · 推荐' },
  { id: 'advanced', label: '进阶 C1', desc: '地道表达 · 深度探讨' },
];

export const PracticePage: React.FC<Props> = ({
  settings,
  sessions,
  activeSession,
  activeMessages,
  loadingSession,
  creatingNew,
  onStartNewView,
  onSelectActiveSession,
  onOpenReport,
  onSessionStarted,
  onMessagesAppended,
  onSessionRenamed,
  onSessionCompleted,
  onGoSettings,
}) => {
  const [selectedScenario, setSelectedScenario] = useState('daily-free-talk');
  const [customTopic, setCustomTopic] = useState('');
  const [customTitle, setCustomTitle] = useState('');
  const [level, setLevel] = useState<'beginner' | 'intermediate' | 'advanced'>(settings.englishLevel);
  const [starting, setStarting] = useState(false);

  const [busyStatus, setBusyStatus] = useState('');
  const [error, setError] = useState('');
  const [blindMode, setBlindMode] = useState(false);
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [showEndModal, setShowEndModal] = useState(false);
  const [ending, setEnding] = useState(false);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');

  const bottomRef = useRef<HTMLDivElement | null>(null);

  const activeSessions = sessions.filter((s) => s.status === 'active');
  const completedSessions = sessions.filter((s) => s.status !== 'active');

  useEffect(() => {
    setLevel(settings.englishLevel);
  }, [settings.englishLevel]);

  useEffect(() => {
    setError('');
    setEditingTitle(false);
    setRevealedIds({});
  }, [activeSession?.id, creatingNew]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeMessages.length, busyStatus, activeSession?.id]);

  const activeProviderCfg = settings.providers[settings.activeProvider];
  const isApiReady = Boolean(activeProviderCfg?.hasApiKey && activeProviderCfg?.model);

  async function autoPlayTutorReply(msg: ChatMessageItem) {
    if (!settings.autoPlayAudio) return;
    try {
      if (msg.audioFile) {
        await playAudioUrl(getAudioUrl(msg.audioFile));
      } else if (msg.content) {
        speakWithBrowserTts(msg.content);
      }
    } catch {
      // Browser autoplay policy may block before user gesture; user can tap replay button
    }
  }

  async function handleStartSession() {
    setError('');
    if (!isApiReady) {
      setError(`请先在「API 设置」中填写 ${settings.activeProvider.toUpperCase()} 的 API Key 再开始对话`);
      return;
    }
    if (selectedScenario === 'custom' && !customTopic.trim()) {
      setError('请输入你想练习的自定义主题');
      return;
    }

    setStarting(true);
    try {
      const res = await api.createSession({
        scenarioId: selectedScenario,
        customTopic: selectedScenario === 'custom' ? customTopic.trim() : undefined,
        title: customTitle.trim() || undefined,
        englishLevel: level,
      });
      setCustomTitle('');
      setCustomTopic('');
      onSessionStarted(res.session, res.messages);
      if (res.messages[0]) {
        void autoPlayTutorReply(res.messages[0]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '开启对话失败');
    } finally {
      setStarting(false);
    }
  }

  async function handleSendText(text: string, sttEngine?: string) {
    if (!activeSession) return;
    const targetSessionId = activeSession.id;
    setError('');
    setBusyStatus('私教正在思考英文回复并合成语音...');
    try {
      const res = await api.sendTextMessage(targetSessionId, text, sttEngine);
      onMessagesAppended(targetSessionId, res.userMessage, res.assistantMessage, Boolean(res.chineseNote));
      void autoPlayTutorReply(res.assistantMessage);
    } catch (err) {
      setError(err instanceof Error ? err.message : '发送失败');
    } finally {
      setBusyStatus('');
    }
  }

  async function handleSendAudio(blob: Blob, filename: string, textOverride?: string) {
    if (!activeSession) return;
    const targetSessionId = activeSession.id;
    setError('');
    setBusyStatus(
      textOverride
        ? '私教正在思考英文回复...'
        : settings.sttMode === 'local-whisper'
          ? '正在用本地 Whisper 识别语音，随后生成英文回复...'
          : '正在识别语音并生成私教英文回复...'
    );
    try {
      const res = await api.sendVoiceMessage(targetSessionId, blob, filename, textOverride);
      onMessagesAppended(targetSessionId, res.userMessage, res.assistantMessage, Boolean(res.chineseNote));
      void autoPlayTutorReply(res.assistantMessage);
    } catch (err) {
      setError(err instanceof Error ? err.message : '语音处理失败');
    } finally {
      setBusyStatus('');
    }
  }

  async function handleConfirmEndSession() {
    if (!activeSession) return;
    const targetId = activeSession.id;
    stopAllAudio();
    setEnding(true);
    setError('');
    try {
      await api.endSession(targetId);
      setShowEndModal(false);
      onSessionCompleted(targetId);
    } catch (err) {
      setError(err instanceof Error ? err.message : '结束对话失败');
    } finally {
      setEnding(false);
    }
  }

  async function handleCommitRename() {
    if (!activeSession) return;
    const trimmed = titleDraft.trim();
    setEditingTitle(false);
    if (!trimmed || trimmed === activeSession.title) return;
    try {
      await onSessionRenamed(activeSession.id, trimmed);
    } catch (err) {
      setError(err instanceof Error ? err.message : '重命名失败');
    }
  }

  const isBusy = Boolean(busyStatus) || ending;

  // ==================== NEW CONVERSATION / SCENARIO PICKER ====================
  if (creatingNew || !activeSession) {
    return (
      <div className="flex-1 overflow-y-auto px-4 py-6 md:px-8 md:py-8">
        <div className="mx-auto max-w-3xl space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-2xl font-bold tracking-tight text-stone-900">开启一场新口语对话</h2>
              <p className="mt-1 text-sm text-stone-500">
                可同时保持多场对话并行，互不干扰；每场对话独立生成各自的完整记录与分析报告。
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700 border border-indigo-200/70">
              <Sparkles className="h-3.5 w-3.5" />
              {settings.activeProvider.toUpperCase()} · {activeProviderCfg?.model || '未配置'}
            </span>
          </div>

          {/* Ongoing parallel sessions strip */}
          {activeSessions.length > 0 && (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="flex items-center gap-1.5 text-xs font-bold text-emerald-900">
                  <Play className="h-3.5 w-3.5 fill-emerald-600 text-emerald-600" />
                  当前有 {activeSessions.length} 场进行中的对话（未结束，随时点选继续聊）
                </h3>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {activeSessions.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => onSelectActiveSession(s.id)}
                    className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200/90 bg-white px-3.5 py-2.5 text-left transition hover:border-emerald-400 hover:shadow-xs cursor-pointer"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-stone-900">{s.title}</p>
                      <p className="mt-0.5 truncate text-[11px] text-stone-500">
                        {s.lastMessagePreview || '点击继续对话'}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <span className="block text-[11px] font-semibold text-emerald-700">继续聊 →</span>
                      <span className="block text-[10px] text-stone-400">{formatRelativeTime(s.updatedAt)}</span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {!isApiReady && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="h-5 w-5 shrink-0 text-amber-600 mt-0.5" />
                <div>
                  <p className="font-semibold">尚未配置模型 API Key</p>
                  <p className="mt-0.5 text-xs text-amber-800">
                    请先填写你的 DeepSeek、OpenAI 或 Google Gemini API Key，配置后所有设备自动同步。
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onGoSettings}
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer"
              >
                <Settings className="h-3.5 w-3.5" />
                去配置 API
              </button>
            </div>
          )}

          {/* Level selector */}
          <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-stone-500">
              选择私教口语难度
            </h3>
            <div className="grid grid-cols-3 gap-2.5">
              {LEVELS.map((l) => {
                const active = level === l.id;
                return (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => setLevel(l.id)}
                    className={`rounded-xl border p-3 text-left transition cursor-pointer ${
                      active
                        ? 'border-indigo-600 bg-indigo-50/70 ring-1 ring-indigo-600'
                        : 'border-stone-200 bg-stone-50/50 hover:bg-stone-100/70'
                    }`}
                  >
                    <p className={`text-sm font-semibold ${active ? 'text-indigo-900' : 'text-stone-800'}`}>
                      {l.label}
                    </p>
                    <p className="mt-0.5 text-[11px] text-stone-500">{l.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Scenario cards */}
          <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
            <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-stone-500">
              选择本场练习场景
            </h3>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {settings.meta.scenarios.map((sc) => {
                const active = selectedScenario === sc.id;
                return (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() => setSelectedScenario(sc.id)}
                    className={`flex items-start gap-3 rounded-2xl border p-3.5 text-left transition cursor-pointer ${
                      active
                        ? 'border-indigo-600 bg-indigo-50/60 ring-1 ring-indigo-600'
                        : 'border-stone-200 bg-white hover:border-stone-300 hover:bg-stone-50'
                    }`}
                  >
                    <span className="text-2xl leading-none">{sc.emoji}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-semibold text-sm text-stone-900">{sc.name}</p>
                        <span className="text-[11px] text-stone-400">{sc.englishName}</span>
                      </div>
                      <p className="mt-1 text-xs text-stone-500 line-clamp-2">{sc.description}</p>
                    </div>
                  </button>
                );
              })}

              {/* Custom topic card */}
              <button
                type="button"
                onClick={() => setSelectedScenario('custom')}
                className={`flex items-start gap-3 rounded-2xl border p-3.5 text-left transition sm:col-span-2 cursor-pointer ${
                  selectedScenario === 'custom'
                    ? 'border-indigo-600 bg-indigo-50/60 ring-1 ring-indigo-600'
                    : 'border-dashed border-stone-300 bg-stone-50/40 hover:bg-stone-50'
                }`}
              >
                <span className="text-2xl leading-none">✨</span>
                <div className="flex-1">
                  <p className="font-semibold text-sm text-stone-900">自定义话题</p>
                  <p className="mt-0.5 text-xs text-stone-500">
                    想聊任何特定场景（如租房砍价、健身饮食、汇报一个具体 Bug）都可以直接写在这里
                  </p>
                  {selectedScenario === 'custom' && (
                    <input
                      type="text"
                      value={customTopic}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => setCustomTopic(e.target.value)}
                      placeholder="例如：向外国同事介绍我的周末徒步计划..."
                      className="mt-2.5 w-full rounded-xl border border-indigo-200 bg-white px-3 py-2 text-sm text-stone-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
                    />
                  )}
                </div>
              </button>
            </div>

            {/* Optional custom session title */}
            <div className="mt-4 border-t border-stone-100 pt-3.5">
              <label className="mb-1 block text-xs font-semibold text-stone-600">
                本场会话名称（选填，留空将自动按场景与序号命名，方便区分多场对话和报告）
              </label>
              <input
                type="text"
                maxLength={48}
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
                placeholder="例如：周四晚间日常聊 / 下周面试模拟"
                className="w-full rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-100"
              />
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
              {error}
            </div>
          )}

          <button
            type="button"
            disabled={starting}
            onClick={handleStartSession}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-indigo-600 py-4 text-base font-semibold text-white shadow-lg shadow-indigo-200 transition hover:bg-indigo-700 active:scale-[0.99] disabled:opacity-60 cursor-pointer"
          >
            {starting ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin" />
                <span>正在准备私教开场白...</span>
              </>
            ) : (
              <>
                <Sparkles className="h-5 w-5" />
                <span>
                  {activeSessions.length > 0
                    ? '开启新的并行对话（保留其他进行中对话）'
                    : '开始沉浸式英文口语对话'}
                </span>
              </>
            )}
          </button>
        </div>
      </div>
    );
  }

  // ==================== LIVE CONVERSATION ROOM ====================
  const chineseTurnCount = activeMessages.filter((m) => m.role === 'user' && m.hasChinese).length;
  const userTurnCount = activeMessages.filter((m) => m.role === 'user').length;
  const otherActiveCount = activeSessions.filter((s) => s.id !== activeSession.id).length;

  return (
    <div className="relative flex h-full min-h-0 flex-col bg-[#F8F7F4]">
      {/* Top Bar */}
      <header className="flex items-center justify-between gap-2 border-b border-stone-200 bg-white/95 backdrop-blur px-3.5 sm:px-4 py-3 safe-top">
        <div className="flex min-w-0 items-center gap-2.5">
          {/* Multi-session Switcher Button */}
          <button
            type="button"
            disabled={isBusy}
            onClick={() => setDrawerOpen(true)}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-stone-200 bg-stone-50 px-2.5 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-100 disabled:opacity-50 cursor-pointer"
            title="切换或管理多场会话"
          >
            <Layers className="h-4 w-4 text-indigo-600" />
            <span className="hidden sm:inline">会话</span>
            <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
              {activeSessions.length}
            </span>
          </button>

          <div className="min-w-0">
            {editingTitle ? (
              <div className="flex items-center gap-1">
                <input
                  type="text"
                  autoFocus
                  maxLength={48}
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleCommitRename();
                    if (e.key === 'Escape') setEditingTitle(false);
                  }}
                  className="w-40 sm:w-56 rounded-lg border border-indigo-400 bg-white px-2 py-0.5 text-sm font-bold text-stone-900 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void handleCommitRename()}
                  className="rounded-lg bg-indigo-600 p-1 text-white hover:bg-indigo-700 cursor-pointer"
                >
                  <Check className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" />
                <h2 className="truncate text-sm font-bold text-stone-900">{activeSession.title}</h2>
                <button
                  type="button"
                  onClick={() => {
                    setTitleDraft(activeSession.title);
                    setEditingTitle(true);
                  }}
                  className="rounded p-0.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700 cursor-pointer shrink-0"
                  title="重命名本场会话"
                >
                  <Pencil className="h-3 w-3" />
                </button>
              </div>
            )}
            <p className="mt-0.5 text-[11px] text-stone-500 truncate">
              已聊 {userTurnCount} 句
              {chineseTurnCount > 0 && (
                <span className="ml-1.5 text-amber-700 font-medium">· {chineseTurnCount} 处中文</span>
              )}
              {otherActiveCount > 0 && (
                <span className="ml-1.5 text-emerald-700">· 另有 {otherActiveCount} 场进行中</span>
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* New Parallel Conversation (does NOT end current session!) */}
          <button
            type="button"
            disabled={isBusy}
            onClick={() => {
              stopAllAudio();
              onStartNewView();
            }}
            className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50 cursor-pointer"
            title="不结束当前对话，直接开启一场新对话"
          >
            <Plus className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">新对话</span>
          </button>

          <button
            type="button"
            onClick={() => setBlindMode((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-medium border transition cursor-pointer ${
              blindMode
                ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                : 'border-stone-200 bg-stone-50 text-stone-600 hover:bg-stone-100'
            }`}
            title="开启后默认模糊私教文字，练纯听力，点击气泡可查看文字"
          >
            {blindMode ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            <span className="hidden md:inline">{blindMode ? '盲听中' : '盲听'}</span>
          </button>

          <button
            type="button"
            disabled={isBusy}
            onClick={() => setShowEndModal(true)}
            className="inline-flex items-center gap-1.5 rounded-full bg-stone-900 px-3 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-stone-800 active:scale-95 disabled:opacity-50 cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>结束本场</span>
          </button>
        </div>
      </header>

      {/* Message Stream */}
      <div className="flex-1 overflow-y-auto px-4 py-5">
        {loadingSession ? (
          <div className="flex h-full items-center justify-center">
            <div className="flex items-center gap-2 text-sm text-stone-500">
              <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
              <span>正在切换会话记录...</span>
            </div>
          </div>
        ) : (
          <div className="mx-auto max-w-2xl space-y-4">
            <div className="rounded-2xl border border-indigo-100 bg-indigo-50/60 px-4 py-2.5 text-center text-xs text-indigo-800">
              当前会话：<strong>{activeSession.title}</strong>（编号 #{activeSession.id.slice(0, 6)}）。
              点右上角「+ 新对话」可保留本场并另开新对话；只有点「结束本场」才会结束并生成本场专属报告。
            </div>

            {activeMessages.map((msg) => {
              const isUser = msg.role === 'user';
              const isHidden = !isUser && blindMode && !revealedIds[msg.id];

              return (
                <div key={msg.id} className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className={`max-w-[86%] sm:max-w-[78%] rounded-2xl px-4 py-3 shadow-xs ${
                      isUser
                        ? 'rounded-br-sm bg-indigo-600 text-white'
                        : 'rounded-bl-sm border border-stone-200/90 bg-white text-stone-900'
                    }`}
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-3">
                      <span
                        className={`text-[11px] font-semibold ${
                          isUser ? 'text-indigo-200' : 'text-indigo-600'
                        }`}
                      >
                        {isUser ? '你' : 'Echo 私教 (English Only)'}
                      </span>

                      <SpeakButton
                        audioFile={msg.audioFile}
                        text={!isUser ? msg.content : undefined}
                        ttsMode={settings.ttsMode}
                        label={isUser ? (msg.audioFile ? '我的原声' : undefined) : '听朗读'}
                        variant={isUser ? 'inverted' : 'default'}
                      />
                    </div>

                    {isUser ? (
                      <p className="text-[15px] leading-relaxed whitespace-pre-wrap break-words">
                        <HighlightChinese text={msg.content} inverted />
                      </p>
                    ) : (
                      <div
                        onClick={() => {
                          if (isHidden) {
                            setRevealedIds((prev) => ({ ...prev, [msg.id]: true }));
                          }
                        }}
                        className={isHidden ? 'cursor-pointer select-none' : ''}
                      >
                        <p
                          className={`text-[15px] leading-relaxed whitespace-pre-wrap break-words transition ${
                            isHidden ? 'blur-sm opacity-60' : ''
                          }`}
                        >
                          {msg.content}
                        </p>
                        {isHidden && (
                          <p className="mt-1 text-[11px] text-indigo-600 font-medium">
                            点击查看英文原文
                          </p>
                        )}
                      </div>
                    )}

                    {isUser && msg.hasChinese && (
                      <div className="mt-2.5 flex items-center gap-1.5 rounded-lg bg-amber-400/20 px-2.5 py-1 text-[11px] text-amber-100 border border-amber-300/30">
                        <BookMarked className="h-3.5 w-3.5 shrink-0" />
                        <span>已自动记录中文卡壳至「中文复盘本」</span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {error && (
              <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
                {error}
              </div>
            )}

            <div ref={bottomRef} />
          </div>
        )}
      </div>

      {/* Bottom Voice / Text Input Dock */}
      <VoiceDock
        sttMode={settings.sttMode}
        disabled={isBusy || loadingSession}
        statusText={busyStatus}
        onSendText={handleSendText}
        onSendAudio={handleSendAudio}
      />

      {/* Multi-Session Switcher Drawer */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 flex bg-stone-900/40 backdrop-blur-xs"
          onClick={() => setDrawerOpen(false)}
        >
          <div
            className="flex h-full w-full max-w-sm flex-col bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-stone-200 px-4 py-3.5">
              <div>
                <h3 className="text-base font-bold text-stone-900">多会话管理</h3>
                <p className="text-[11px] text-stone-500">
                  自由切换进行中的对话，或查看任意一场的专属报告
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="rounded-full p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-3 border-b border-stone-100">
              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(false);
                  stopAllAudio();
                  onStartNewView();
                }}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-600 py-2.5 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>开启新对话（保留当前进行中对话）</span>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-5">
              {/* Active sessions */}
              <div>
                <p className="mb-2 px-1 text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                  进行中的对话 ({activeSessions.length})
                </p>
                <div className="space-y-2">
                  {activeSessions.map((s) => {
                    const isCurrent = s.id === activeSession.id;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => {
                          setDrawerOpen(false);
                          if (!isCurrent) {
                            stopAllAudio();
                            onSelectActiveSession(s.id);
                          }
                        }}
                        className={`w-full rounded-2xl border p-3 text-left transition cursor-pointer ${
                          isCurrent
                            ? 'border-indigo-500 bg-indigo-50/70 ring-1 ring-indigo-500'
                            : 'border-stone-200 bg-stone-50/50 hover:border-emerald-300 hover:bg-emerald-50/40'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-bold text-stone-900">{s.title}</span>
                          {isCurrent ? (
                            <span className="shrink-0 rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-semibold text-white">
                              当前
                            </span>
                          ) : (
                            <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                              进行中
                            </span>
                          )}
                        </div>
                        {s.lastMessagePreview && (
                          <p className="mt-1 truncate text-xs text-stone-500">{s.lastMessagePreview}</p>
                        )}
                        <div className="mt-1.5 flex items-center gap-3 text-[11px] text-stone-400">
                          <span className="inline-flex items-center gap-1">
                            <MessageSquare className="h-3 w-3" />
                            {s.userTurnCount ?? 0} 句发言
                          </span>
                          {(s.chineseCount || 0) > 0 && (
                            <span className="text-amber-700">{s.chineseCount} 处中文</span>
                          )}
                          <span>{formatRelativeTime(s.updatedAt)}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Recent completed sessions & reports */}
              {completedSessions.length > 0 && (
                <div>
                  <p className="mb-2 px-1 text-[11px] font-bold uppercase tracking-wider text-stone-500">
                    已结束与对应报告 ({completedSessions.length})
                  </p>
                  <div className="space-y-2">
                    {completedSessions.slice(0, 12).map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => {
                          setDrawerOpen(false);
                          stopAllAudio();
                          onOpenReport(s.id);
                        }}
                        className="w-full rounded-2xl border border-stone-200 bg-white p-3 text-left transition hover:border-indigo-300 hover:bg-indigo-50/30 cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-bold text-stone-800">{s.title}</span>
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                            <FileText className="h-2.5 w-2.5" />
                            {s.overallScore !== null && s.overallScore !== undefined
                              ? `${s.overallScore}分`
                              : '查看报告'}
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] text-stone-400">
                          #{s.id.slice(0, 6)} · {formatRelativeTime(s.endedAt || s.updatedAt)} · {s.messageCount || 0} 条消息
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Explicit End Session Modal (strictly scoped to THIS session) */}
      {showEndModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-3xl bg-white p-6 shadow-2xl">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <h3 className="text-lg font-bold text-stone-900">结束「{activeSession.title}」并复盘？</h3>
            <p className="mt-2 text-sm text-stone-600 leading-relaxed">
              确认后，将仅结束本场会话（#{activeSession.id.slice(0, 6)}）并生成它的专属分析报告与完整对话记录。
              {otherActiveCount > 0 && `你另外 ${otherActiveCount} 场进行中的对话不会受任何影响。`}
            </p>
            <div className="mt-5 flex gap-2.5">
              <button
                type="button"
                disabled={ending}
                onClick={() => setShowEndModal(false)}
                className="flex-1 rounded-xl border border-stone-200 py-2.5 text-sm font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-50 cursor-pointer"
              >
                暂不结束
              </button>
              <button
                type="button"
                disabled={ending}
                onClick={handleConfirmEndSession}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60 cursor-pointer"
              >
                {ending ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>生成报告中...</span>
                  </>
                ) : (
                  <span>结束并出报告</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
