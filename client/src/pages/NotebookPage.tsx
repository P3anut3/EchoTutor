import React, { useEffect, useState } from 'react';
import {
  BookMarked,
  CheckCircle2,
  Circle,
  ExternalLink,
  Loader2,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatRelativeTime } from '../lib/audio';
import type { ChineseNoteItem, UserSettings } from '../lib/types';
import { HighlightChinese } from '../components/HighlightChinese';
import { SpeakButton } from '../components/SpeakButton';

interface Props {
  settings: UserSettings;
  onOpenSession: (sessionId: string, sessionStatus?: string) => void;
  onStatsChanged: (pendingCount: number) => void;
}

export const NotebookPage: React.FC<Props> = ({ settings, onOpenSession, onStatsChanged }) => {
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'mastered'>('all');
  const [query, setQuery] = useState('');
  const [notes, setNotes] = useState<ChineseNoteItem[]>([]);
  const [stats, setStats] = useState({ total: 0, mastered: 0, pending: 0 });
  const [loading, setLoading] = useState(true);
  const [enrichingId, setEnrichingId] = useState<string | null>(null);
  const [error, setError] = useState('');

  async function loadNotes(filter = statusFilter, search = query) {
    setLoading(true);
    setError('');
    try {
      const res = await api.listNotes({ status: filter, q: search.trim() || undefined });
      setNotes(res.notes);
      setStats(res.stats);
      onStatsChanged(res.stats.pending);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载中文复盘本失败');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadNotes(statusFilter, query);
  }, [statusFilter]);

  async function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    await loadNotes(statusFilter, query);
  }

  async function handleToggleMastered(note: ChineseNoteItem) {
    const next = !note.mastered;
    try {
      await api.updateNote(note.id, { mastered: next });
      await loadNotes(statusFilter, query);
    } catch (err) {
      setError(err instanceof Error ? err.message : '更新状态失败');
    }
  }

  async function handleEnrich(note: ChineseNoteItem) {
    setEnrichingId(note.id);
    setError('');
    try {
      const res = await api.enrichNote(note.id);
      setNotes((prev) =>
        prev.map((n) =>
          n.id === note.id
            ? {
                ...n,
                suggestedEnglish: res.suggestedEnglish,
                keyPhrases: res.keyPhrases,
                explanation: res.explanation,
              }
            : n
        )
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : '生成英文表达失败，请确认 API Key 已配置');
    } finally {
      setEnrichingId(null);
    }
  }

  async function handleDelete(id: string) {
    if (!window.confirm('确认删除这条中文复盘记录？')) return;
    try {
      await api.deleteNote(id);
      await loadNotes(statusFilter, query);
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除失败');
    }
  }

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 md:px-8 md:py-8">
      <div className="mx-auto max-w-3xl space-y-5">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-stone-900">中文卡壳复盘本</h2>
          <p className="mt-1 text-sm text-stone-500">
            你在历次对话中脱口而出的中文都会自动收录在这里，帮你逐一攻克「想说却说不出来的英文」。
          </p>
        </div>

        {/* Stats Row */}
        <div className="grid grid-cols-3 gap-3">
          <div className="rounded-2xl border border-stone-200 bg-white p-3.5 text-center">
            <p className="text-2xl font-extrabold text-stone-900 tabular-nums">{stats.total}</p>
            <p className="mt-0.5 text-xs text-stone-500">累计收录</p>
          </div>
          <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3.5 text-center">
            <p className="text-2xl font-extrabold text-amber-800 tabular-nums">{stats.pending}</p>
            <p className="mt-0.5 text-xs text-amber-700">待复习</p>
          </div>
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-center">
            <p className="text-2xl font-extrabold text-emerald-800 tabular-nums">{stats.mastered}</p>
            <p className="mt-0.5 text-xs text-emerald-700">已掌握</p>
          </div>
        </div>

        {/* Filters & Search */}
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="grid grid-cols-3 rounded-2xl bg-stone-200/70 p-1 sm:w-64 shrink-0">
            {(
              [
                { id: 'all', label: '全部' },
                { id: 'pending', label: '待复习' },
                { id: 'mastered', label: '已掌握' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id)}
                className={`rounded-xl py-1.5 text-xs font-semibold transition cursor-pointer ${
                  statusFilter === f.id
                    ? 'bg-white text-stone-900 shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <form onSubmit={handleSearchSubmit} className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索中文或英文表达..."
              className="w-full rounded-2xl border border-stone-200 bg-white py-2 pl-10 pr-4 text-sm text-stone-900 placeholder:text-stone-400 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-100"
            />
          </form>
        </div>

        {error && (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
            {error}
          </div>
        )}

        {loading ? (
          <div className="flex justify-center py-16">
            <Loader2 className="h-6 w-6 animate-spin text-indigo-600" />
          </div>
        ) : notes.length === 0 ? (
          <div className="rounded-3xl border border-stone-200 bg-white p-10 text-center">
            <BookMarked className="mx-auto h-10 w-10 text-stone-300" />
            <h3 className="mt-3 text-base font-bold text-stone-800">暂无中文复盘记录</h3>
            <p className="mt-1 text-xs text-stone-500">
              和私教聊天时，如果某个意思想不起来直接说了中文，它会自动保存在这里。
            </p>
          </div>
        ) : (
          <div className="space-y-3.5 pb-6">
            {notes.map((note) => (
              <article
                key={note.id}
                className={`rounded-3xl border p-4 sm:p-5 transition ${
                  note.mastered
                    ? 'border-emerald-200/80 bg-emerald-50/25'
                    : 'border-stone-200 bg-white shadow-xs'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {note.chineseSegments.map((seg, i) => (
                      <span
                        key={i}
                        className="rounded-lg bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-900 border border-amber-200"
                      >
                        {seg}
                      </span>
                    ))}
                  </div>
                  <span className="text-[11px] text-stone-400">{formatRelativeTime(note.createdAt)}</span>
                </div>

                <p className="mt-2.5 text-sm text-stone-800 leading-relaxed">
                  <HighlightChinese text={note.fullUtterance} />
                </p>

                {note.tutorContext && (
                  <p className="mt-2 rounded-xl bg-stone-50 px-3 py-2 text-xs text-stone-500 border border-stone-200/60">
                    <span className="font-semibold text-stone-600">当时语境：</span>
                    {note.tutorContext}
                  </p>
                )}

                {note.suggestedEnglish ? (
                  <div className="mt-3 rounded-2xl border border-indigo-100 bg-indigo-50/60 p-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-indigo-600">
                          地道英文表达
                        </span>
                        <p className="mt-0.5 text-sm font-bold text-indigo-950">
                          {note.suggestedEnglish}
                        </p>
                      </div>
                      <SpeakButton
                        text={note.suggestedEnglish}
                        ttsMode={settings.ttsMode}
                        label="跟读"
                      />
                    </div>
                    {note.keyPhrases.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {note.keyPhrases.map((kp, i) => (
                          <span
                            key={i}
                            className="rounded-full bg-white px-2.5 py-0.5 text-xs font-medium text-indigo-700 border border-indigo-200/70"
                          >
                            {kp}
                          </span>
                        ))}
                      </div>
                    )}
                    {note.explanation && (
                      <p className="text-xs text-stone-600 leading-relaxed">{note.explanation}</p>
                    )}
                  </div>
                ) : (
                  <div className="mt-3 flex items-center justify-between gap-2 rounded-2xl border border-dashed border-stone-300 bg-stone-50 px-3.5 py-2.5">
                    <span className="text-xs text-stone-500">
                      结束该轮对话后会自动生成地道英文，或现在立即生成：
                    </span>
                    <button
                      type="button"
                      disabled={enrichingId === note.id}
                      onClick={() => handleEnrich(note)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60 cursor-pointer"
                    >
                      {enrichingId === note.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                      <span>AI 生成英文</span>
                    </button>
                  </div>
                )}

                <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 pt-3">
                  <button
                    type="button"
                    onClick={() => handleToggleMastered(note)}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition cursor-pointer ${
                      note.mastered
                        ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                        : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
                    }`}
                  >
                    {note.mastered ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>已掌握（点击重新复习）</span>
                      </>
                    ) : (
                      <>
                        <Circle className="h-3.5 w-3.5" />
                        <span>标记为已掌握</span>
                      </>
                    )}
                  </button>

                  <div className="flex items-center gap-2">
                    {note.sessionTitle && (
                      <button
                        type="button"
                        onClick={() => onOpenSession(note.sessionId, note.sessionStatus)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-800 cursor-pointer"
                      >
                        <span>
                          来自：{note.sessionTitle}
                          {note.sessionStatus === 'active' ? '（进行中）' : ''}
                        </span>
                        <ExternalLink className="h-3 w-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDelete(note.id)}
                      className="rounded-full p-1.5 text-stone-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                      title="删除记录"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
