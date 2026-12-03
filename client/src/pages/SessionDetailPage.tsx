import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Award,
  BookMarked,
  Check,
  CheckCircle2,
  FileText,
  Lightbulb,
  Loader2,
  MessageSquareText,
  Mic,
  Pencil,
  RefreshCw,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatRelativeTime } from '../lib/audio';
import type { ChatMessageItem, ChineseNoteItem, SessionInfo, SessionReport, UserSettings } from '../lib/types';
import { HighlightChinese } from '../components/HighlightChinese';
import { SpeakButton } from '../components/SpeakButton';

interface Props {
  sessionId: string;
  settings: UserSettings;
  onBack: () => void;
  onSessionRenamed?: (sessionId: string, title: string) => Promise<void>;
  onNotesUpdated: () => void;
}

export const SessionDetailPage: React.FC<Props> = ({
  sessionId,
  settings,
  onBack,
  onSessionRenamed,
  onNotesUpdated,
}) => {
  const [loading, setLoading] = useState(true);
  const [regenerating, setRegenerating] = useState(false);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'report' | 'transcript'>('report');
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');

  const [session, setSession] = useState<SessionInfo | null>(null);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [report, setReport] = useState<SessionReport | null>(null);
  const [notes, setNotes] = useState<ChineseNoteItem[]>([]);

  async function loadDetail() {
    setLoading(true);
    setError('');
    try {
      const data = await api.getSessionDetail(sessionId);
      setSession(data.session);
      setMessages(data.messages);
      setReport(data.report);
      setNotes(data.chineseNotes);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载对话详情失败');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadDetail();
  }, [sessionId]);

  async function handleRegenerate() {
    setRegenerating(true);
    setError('');
    try {
      const res = await api.regenerateReport(sessionId);
      setReport(res.report);
      onNotesUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : '重新生成报告失败');
    } finally {
      setRegenerating(false);
    }
  }

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <div className="flex items-center gap-2 text-sm text-stone-500">
          <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
          <span>正在加载完整对话与分析报告...</span>
        </div>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
        <p className="text-sm text-rose-600">{error || '未找到该轮对话'}</p>
        <button
          type="button"
          onClick={onBack}
          className="mt-4 rounded-xl bg-stone-900 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
        >
          返回列表
        </button>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#F8F7F4]">
      {/* Sticky Header */}
      <header className="border-b border-stone-200 bg-white px-4 py-3.5 safe-top">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-stone-200 bg-stone-50 text-stone-700 hover:bg-stone-100 cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" />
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
                    onKeyDown={async (e) => {
                      if (e.key === 'Escape') setEditingTitle(false);
                      if (e.key === 'Enter') {
                        const trimmed = titleDraft.trim();
                        setEditingTitle(false);
                        if (trimmed && trimmed !== session.title && onSessionRenamed) {
                          await onSessionRenamed(session.id, trimmed);
                          setSession((prev) => (prev ? { ...prev, title: trimmed } : prev));
                        }
                      }
                    }}
                    className="w-48 rounded-lg border border-indigo-400 bg-white px-2 py-0.5 text-sm font-bold text-stone-900 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const trimmed = titleDraft.trim();
                      setEditingTitle(false);
                      if (trimmed && trimmed !== session.title && onSessionRenamed) {
                        await onSessionRenamed(session.id, trimmed);
                        setSession((prev) => (prev ? { ...prev, title: trimmed } : prev));
                      }
                    }}
                    className="rounded-lg bg-indigo-600 p-1 text-white hover:bg-indigo-700 cursor-pointer"
                  >
                    <Check className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-1.5">
                  <h2 className="truncate text-base font-bold text-stone-900">{session.title}</h2>
                  <span className="shrink-0 rounded bg-stone-900/5 px-1.5 py-0.5 font-mono text-[10px] text-stone-400">
                    #{session.id.slice(0, 6)}
                  </span>
                  {onSessionRenamed && (
                    <button
                      type="button"
                      onClick={() => {
                        setTitleDraft(session.title);
                        setEditingTitle(true);
                      }}
                      className="rounded p-0.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700 cursor-pointer"
                      title="重命名该会话"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                  )}
                </div>
              )}
              <p className="text-xs text-stone-500">
                {formatRelativeTime(session.endedAt || session.startedAt)} · 共 {messages.length} 条对话 ·{' '}
                {notes.length} 处中文卡壳
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={regenerating}
            onClick={handleRegenerate}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${regenerating ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">{regenerating ? '生成中...' : '重新生成报告'}</span>
          </button>
        </div>

        {/* Tab Bar */}
        <div className="mx-auto mt-3 grid max-w-4xl grid-cols-2 rounded-2xl bg-stone-100 p-1">
          <button
            type="button"
            onClick={() => setTab('report')}
            className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs sm:text-sm font-semibold transition cursor-pointer ${
              tab === 'report' ? 'bg-white text-indigo-700 shadow-xs' : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            <FileText className="h-4 w-4" />
            <span>本轮分析报告</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('transcript')}
            className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs sm:text-sm font-semibold transition cursor-pointer ${
              tab === 'transcript'
                ? 'bg-white text-indigo-700 shadow-xs'
                : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            <MessageSquareText className="h-4 w-4" />
            <span>完整对话记录 ({messages.length})</span>
          </button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-4 py-5">
        <div className="mx-auto max-w-4xl space-y-5 pb-8">
          {error && (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
              {error}
            </div>
          )}

          {tab === 'report' ? (
            !report ? (
              <div className="rounded-3xl border border-stone-200 bg-white p-8 text-center">
                <Sparkles className="mx-auto h-10 w-10 text-indigo-500" />
                <h3 className="mt-3 text-base font-bold text-stone-900">尚未生成本轮分析报告</h3>
                <p className="mt-1 text-xs text-stone-500">
                  可能是结束对话时 API 暂时不可用，你可以点击下方按钮立即生成。
                </p>
                <button
                  type="button"
                  disabled={regenerating}
                  onClick={handleRegenerate}
                  className="mt-4 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 cursor-pointer"
                >
                  {regenerating && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>立即生成分析报告</span>
                </button>
              </div>
            ) : (
              <>
                {/* Score & Summary Hero */}
                <section className="rounded-3xl border border-stone-200 bg-white p-5 sm:p-6 shadow-xs">
                  <div className="flex flex-col sm:flex-row sm:items-center gap-5">
                    <div className="flex shrink-0 items-center gap-4">
                      <div className="flex h-20 w-20 flex-col items-center justify-center rounded-3xl bg-gradient-to-br from-indigo-600 to-indigo-800 text-white shadow-md shadow-indigo-200">
                        <span className="text-2xl font-extrabold tabular-nums leading-none">
                          {report.overall_score}
                        </span>
                        <span className="mt-1 text-[10px] text-indigo-200">综合表现</span>
                      </div>
                      <div className="sm:hidden">
                        <h3 className="text-base font-bold text-stone-900">本轮口语复盘总结</h3>
                        <p className="text-xs text-stone-500">
                          模型：{report._meta?.providerUsed || session.providerUsed} /{' '}
                          {report._meta?.modelUsed || session.modelUsed}
                        </p>
                      </div>
                    </div>

                    <div className="flex-1">
                      <div className="hidden sm:flex items-center justify-between mb-1.5">
                        <h3 className="text-base font-bold text-stone-900">本轮口语复盘总结</h3>
                        <span className="text-xs text-stone-400">
                          {report._meta?.providerUsed || session.providerUsed} ·{' '}
                          {report._meta?.modelUsed || session.modelUsed}
                        </span>
                      </div>
                      <p className="text-sm leading-relaxed text-stone-700">{report.summary}</p>
                    </div>
                  </div>

                  {/* 4 sub-scores */}
                  <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {[
                      { label: '流畅度', val: report.scores.fluency },
                      { label: '词汇表达', val: report.scores.vocabulary },
                      { label: '语法准确', val: report.scores.grammar },
                      { label: '地道自然', val: report.scores.naturalness },
                    ].map((item) => (
                      <div key={item.label} className="rounded-2xl bg-stone-50 p-3 border border-stone-100">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-stone-500">{item.label}</span>
                          <span className="font-bold text-stone-900 tabular-nums">{item.val}</span>
                        </div>
                        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-stone-200">
                          <div
                            className="h-full rounded-full bg-indigo-600 transition-all"
                            style={{ width: `${Math.min(100, Math.max(0, item.val))}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </section>

                {/* Strengths */}
                {report.strengths.length > 0 && (
                  <section className="rounded-3xl border border-emerald-200/80 bg-emerald-50/50 p-5">
                    <h3 className="flex items-center gap-2 text-sm font-bold text-emerald-900">
                      <Award className="h-4 w-4 text-emerald-600" />
                      本轮亮点
                    </h3>
                    <ul className="mt-3 space-y-2">
                      {report.strengths.map((s, idx) => (
                        <li key={idx} className="flex items-start gap-2 text-sm text-emerald-900/90">
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                          <span>{s}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {/* Pronunciation Issues */}
                <section className="rounded-3xl border border-stone-200 bg-white p-5 shadow-xs">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="flex items-center gap-2 text-sm font-bold text-stone-900">
                      <Mic className="h-4 w-4 text-rose-600" />
                      发音提示与疑似易错词
                    </h3>
                    <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-[11px] text-stone-500">
                      基于语音识别线索推断
                    </span>
                  </div>
                  <p className="mt-2 rounded-xl bg-stone-50 px-3 py-2 text-xs text-stone-500 border border-stone-200/60">
                    {report.pronunciation_note}
                  </p>

                  {report.pronunciation_issues.length === 0 ? (
                    <p className="mt-3 text-sm text-stone-500">
                      本轮未发现明显的转写异常或疑似读错词，继续保持清晰吐字！
                    </p>
                  ) : (
                    <div className="mt-3.5 space-y-3">
                      {report.pronunciation_issues.map((item, idx) => (
                        <div
                          key={idx}
                          className="rounded-2xl border border-rose-100 bg-rose-50/40 p-4 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2 text-sm">
                              <span className="rounded bg-white px-2 py-0.5 text-xs font-medium text-stone-500 border border-stone-200">
                                Turn {item.turn_index}
                              </span>
                              <span className="line-through text-rose-700 font-medium">{item.heard_as}</span>
                              <span className="text-stone-400">→</span>
                              <span className="font-bold text-stone-900">{item.likely_intended}</span>
                              {item.ipa && (
                                <span className="rounded-md bg-indigo-50 px-2 py-0.5 font-mono text-xs text-indigo-700">
                                  {item.ipa}
                                </span>
                              )}
                            </div>
                            <SpeakButton
                              text={item.likely_intended}
                              ttsMode={settings.ttsMode}
                              label="听标准读音"
                            />
                          </div>
                          <p className="text-xs leading-relaxed text-stone-600">{item.tip}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* Expression & Grammar Improvements */}
                <section className="rounded-3xl border border-stone-200 bg-white p-5 shadow-xs">
                  <h3 className="flex items-center gap-2 text-sm font-bold text-stone-900">
                    <Sparkles className="h-4 w-4 text-indigo-600" />
                    表达与语法优化建议 ({report.expression_improvements.length})
                  </h3>

                  {report.expression_improvements.length === 0 ? (
                    <p className="mt-3 text-sm text-stone-500">本轮表达整体准确自然，暂无重点修改项。</p>
                  ) : (
                    <div className="mt-3.5 space-y-3.5">
                      {report.expression_improvements.map((imp, idx) => (
                        <div
                          key={idx}
                          className="rounded-2xl border border-stone-200/90 bg-stone-50/50 p-4 space-y-2.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="rounded bg-white px-2 py-0.5 text-[11px] font-medium text-stone-500 border border-stone-200">
                                Turn {imp.turn_index}
                              </span>
                              <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
                                {imp.issue_type}
                              </span>
                            </div>
                            <SpeakButton
                              text={imp.native_alternative || imp.improved}
                              ttsMode={settings.ttsMode}
                              label="听地道说法"
                            />
                          </div>

                          <div className="space-y-1.5 text-sm">
                            <p className="text-stone-500">
                              <span className="mr-2 inline-block text-xs font-semibold text-stone-400">原句</span>
                              {imp.original}
                            </p>
                            <p className="font-medium text-emerald-800">
                              <span className="mr-2 inline-block text-xs font-semibold text-emerald-600">修正</span>
                              {imp.improved}
                            </p>
                            {imp.native_alternative && imp.native_alternative !== imp.improved && (
                              <p className="font-medium text-indigo-800">
                                <span className="mr-2 inline-block text-xs font-semibold text-indigo-600">地道</span>
                                {imp.native_alternative}
                              </p>
                            )}
                          </div>
                          <p className="rounded-xl bg-white px-3 py-2 text-xs text-stone-600 border border-stone-200/70">
                            {imp.reason}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* Chinese Stuck Moments Review */}
                {(report.chinese_reviews.length > 0 || notes.length > 0) && (
                  <section className="rounded-3xl border border-amber-200 bg-amber-50/40 p-5">
                    <h3 className="flex items-center gap-2 text-sm font-bold text-amber-950">
                      <BookMarked className="h-4 w-4 text-amber-600" />
                      本轮中文卡壳复盘（已同步到「中文复盘本」）
                    </h3>
                    <div className="mt-3.5 space-y-3">
                      {report.chinese_reviews.map((rev, idx) => (
                        <div key={idx} className="rounded-2xl border border-amber-200/80 bg-white p-4 space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <span className="inline-block rounded-md bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
                                中文卡壳：{rev.chinese_text}
                              </span>
                              <p className="mt-1 text-xs text-stone-500">原话：{rev.full_utterance}</p>
                            </div>
                            <SpeakButton
                              text={rev.suggested_english}
                              ttsMode={settings.ttsMode}
                              label="朗读"
                            />
                          </div>
                          <p className="text-sm font-semibold text-indigo-900">
                            地道英文：{rev.suggested_english}
                          </p>
                          {rev.key_phrases?.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                              {rev.key_phrases.map((kp, i) => (
                                <span
                                  key={i}
                                  className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700 border border-indigo-100"
                                >
                                  {kp}
                                </span>
                              ))}
                            </div>
                          )}
                          {rev.explanation && (
                            <p className="text-xs text-stone-600">{rev.explanation}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {/* Key Takeaways & Next Focus */}
                {report.key_takeaways.length > 0 && (
                  <section className="rounded-3xl border border-stone-200 bg-white p-5 shadow-xs">
                    <h3 className="flex items-center gap-2 text-sm font-bold text-stone-900">
                      <Volume2 className="h-4 w-4 text-indigo-600" />
                      本轮值得收藏的实用词句
                    </h3>
                    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {report.key_takeaways.map((tk, idx) => (
                        <div
                          key={idx}
                          className="flex flex-col justify-between rounded-2xl border border-stone-200 bg-stone-50/60 p-3.5"
                        >
                          <div>
                            <div className="flex items-start justify-between gap-2">
                              <p className="font-bold text-sm text-indigo-900">{tk.phrase}</p>
                              <SpeakButton text={tk.example || tk.phrase} ttsMode={settings.ttsMode} />
                            </div>
                            <p className="mt-1 text-xs text-stone-600">{tk.meaning}</p>
                          </div>
                          {tk.example && (
                            <p className="mt-2 border-t border-stone-200/70 pt-2 text-xs italic text-stone-500">
                              “{tk.example}”
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {report.next_practice_focus && (
                  <section className="flex items-start gap-3 rounded-3xl border border-indigo-200 bg-indigo-50/60 p-5">
                    <Lightbulb className="h-5 w-5 shrink-0 text-indigo-600 mt-0.5" />
                    <div>
                      <h3 className="text-sm font-bold text-indigo-950">下次练习建议</h3>
                      <p className="mt-1 text-sm text-indigo-900/90 leading-relaxed">
                        {report.next_practice_focus}
                      </p>
                    </div>
                  </section>
                )}
              </>
            )
          ) : (
            /* Full Transcript Tab */
            <section className="space-y-3">
              {messages.map((msg, idx) => {
                const isUser = msg.role === 'user';
                return (
                  <div
                    key={msg.id}
                    className={`rounded-2xl border p-4 ${
                      isUser
                        ? 'border-indigo-200 bg-indigo-50/50'
                        : 'border-stone-200 bg-white'
                    }`}
                  >
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="rounded bg-stone-900/5 px-2 py-0.5 text-[11px] font-semibold text-stone-500">
                          Turn {idx + 1}
                        </span>
                        <span
                          className={`text-xs font-bold ${
                            isUser ? 'text-indigo-700' : 'text-stone-800'
                          }`}
                        >
                          {isUser ? '你' : 'Echo 私教'}
                        </span>
                        {isUser && msg.hasChinese && (
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                            含中文卡壳
                          </span>
                        )}
                      </div>

                      <SpeakButton
                        audioFile={msg.audioFile}
                        text={!isUser ? msg.content : undefined}
                        ttsMode={settings.ttsMode}
                        label={isUser ? (msg.audioFile ? '回放我的录音' : undefined) : '听私教原声'}
                      />
                    </div>

                    <p className="text-sm leading-relaxed text-stone-800 whitespace-pre-wrap">
                      {isUser ? <HighlightChinese text={msg.content} /> : msg.content}
                    </p>
                  </div>
                );
              })}
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
