import React, { useEffect, useState } from 'react';
import {
  BookMarked,
  Check,
  ChevronRight,
  Clock,
  FileText,
  MessageSquare,
  Pencil,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatRelativeTime } from '../lib/audio';
import type { SessionInfo } from '../lib/types';

interface Props {
  sessions: SessionInfo[];
  onRefresh: () => void;
  onStartNew: () => void;
  onOpenActiveSession: (sessionId: string) => void;
  onOpenReport: (sessionId: string) => void;
  onRenameSession: (sessionId: string, title: string) => Promise<void>;
  onSessionDeleted: (sessionId: string) => void;
}

export const HistoryPage: React.FC<Props> = ({
  sessions,
  onRefresh,
  onStartNew,
  onOpenActiveSession,
  onOpenReport,
  onRenameSession,
  onSessionDeleted,
}) => {
  const [filter, setFilter] = useState<'all' | 'active' | 'completed'>('all');
  const [error, setError] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState('');

  useEffect(() => {
    onRefresh();
  }, []);

  const activeList = sessions.filter((s) => s.status === 'active');
  const completedList = sessions.filter((s) => s.status !== 'active');
  const visible =
    filter === 'active' ? activeList : filter === 'completed' ? completedList : sessions;

  async function handleDelete(e: React.MouseEvent, s: SessionInfo) {
    e.stopPropagation();
    const msg =
      s.status === 'active'
        ? `确定删除进行中的对话「${s.title}」及其全部聊天记录和录音吗？`
        : `确定删除「${s.title}」及其完整记录、录音和专属分析报告吗？`;
    if (!window.confirm(msg)) return;
    try {
      await api.deleteSession(s.id);
      onSessionDeleted(s.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除失败');
    }
  }

  async function handleSaveRename(e: React.MouseEvent | React.KeyboardEvent, id: string) {
    e.stopPropagation();
    const trimmed = titleDraft.trim();
    setEditingId(null);
    if (!trimmed) return;
    try {
      await onRenameSession(id, trimmed);
    } catch (err) {
      setError(err instanceof Error ? err.message : '重命名失败');
    }
  }

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 md:px-8 md:py-8">
      <div className="mx-auto max-w-3xl space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-2xl font-bold tracking-tight text-stone-900">会话与复盘报告</h2>
            <p className="mt-1 text-sm text-stone-500">
              支持多场对话同时进行；每场对话独立保存聊天记录与专属分析报告，互不混淆。
            </p>
          </div>
          <button
            type="button"
            onClick={onStartNew}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>开启新对话</span>
          </button>
        </div>

        {/* Filter Tabs */}
        <div className="grid grid-cols-3 rounded-2xl bg-stone-200/70 p-1 sm:w-80">
          {(
            [
              { id: 'all', label: `全部 (${sessions.length})` },
              { id: 'active', label: `进行中 (${activeList.length})` },
              { id: 'completed', label: `已出报告 (${completedList.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`rounded-xl py-1.5 text-xs font-semibold transition cursor-pointer ${
                filter === tab.id
                  ? 'bg-white text-stone-900 shadow-xs'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {error && (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
            {error}
          </div>
        )}

        {visible.length === 0 ? (
          <div className="rounded-3xl border border-stone-200 bg-white p-10 text-center">
            <Clock className="mx-auto h-10 w-10 text-stone-300" />
            <h3 className="mt-3 text-base font-bold text-stone-800">
              {filter === 'active'
                ? '目前没有进行中的对话'
                : filter === 'completed'
                  ? '还没有已结束的复盘报告'
                  : '还没有练习记录'}
            </h3>
            <p className="mt-1 text-xs text-stone-500">点击右上角「开启新对话」开始练口语吧！</p>
          </div>
        ) : (
          <div className="space-y-3 pb-6">
            {visible.map((s) => {
              const isActive = s.status === 'active';
              const isEditing = editingId === s.id;
              return (
                <div
                  key={s.id}
                  onClick={() => {
                    if (isEditing) return;
                    if (isActive) onOpenActiveSession(s.id);
                    else onOpenReport(s.id);
                  }}
                  className={`group flex items-center justify-between gap-4 rounded-2xl border p-4 transition cursor-pointer ${
                    isActive
                      ? 'border-emerald-300 bg-emerald-50/50 hover:bg-emerald-50'
                      : 'border-stone-200 bg-white hover:border-indigo-300 hover:shadow-xs'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {isActive ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-0.5 text-[11px] font-semibold text-white">
                          <Play className="h-3 w-3 fill-current" />
                          进行中 · 点击续聊
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-bold text-indigo-700 border border-indigo-200/60 tabular-nums">
                          <FileText className="h-3 w-3" />
                          {s.overallScore !== null && s.overallScore !== undefined
                            ? `${s.overallScore} 分 · 专属报告`
                            : '查看报告与记录'}
                        </span>
                      )}

                      {isEditing ? (
                        <div
                          className="flex items-center gap-1"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="text"
                            autoFocus
                            maxLength={48}
                            value={titleDraft}
                            onChange={(e) => setTitleDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void handleSaveRename(e, s.id);
                              if (e.key === 'Escape') setEditingId(null);
                            }}
                            className="w-44 rounded-lg border border-indigo-400 bg-white px-2 py-0.5 text-sm font-bold text-stone-900 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={(e) => void handleSaveRename(e, s.id)}
                            className="rounded-lg bg-indigo-600 p-1 text-white hover:bg-indigo-700 cursor-pointer"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <h3 className="truncate text-sm font-bold text-stone-900">{s.title}</h3>
                      )}

                      <span className="rounded bg-stone-900/5 px-1.5 py-0.5 font-mono text-[10px] text-stone-400">
                        #{s.id.slice(0, 6)}
                      </span>
                    </div>

                    {isActive ? (
                      s.lastMessagePreview && (
                        <p className="mt-1.5 text-xs text-stone-600 line-clamp-1">
                          最近消息：{s.lastMessagePreview}
                        </p>
                      )
                    ) : (
                      s.reportSummary && (
                        <p className="mt-1.5 text-xs text-stone-600 line-clamp-2 leading-relaxed">
                          {s.reportSummary}
                        </p>
                      )
                    )}

                    <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-stone-400">
                      <span>{formatRelativeTime(s.endedAt || s.updatedAt)}</span>
                      <span className="inline-flex items-center gap-1">
                        <MessageSquare className="h-3 w-3" />
                        {s.messageCount || 0} 条消息
                      </span>
                      {(s.chineseCount || 0) > 0 && (
                        <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                          <BookMarked className="h-3 w-3" />
                          {s.chineseCount} 处中文卡壳
                        </span>
                      )}
                      <span className="uppercase">{s.providerUsed}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setTitleDraft(s.title);
                        setEditingId(s.id);
                      }}
                      className="rounded-full p-2 text-stone-400 hover:bg-stone-100 hover:text-stone-700 cursor-pointer"
                      title="重命名会话"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => void handleDelete(e, s)}
                      className="rounded-full p-2 text-stone-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                      title="删除本场记录"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                    <ChevronRight className="h-5 w-5 text-stone-300 group-hover:text-indigo-600 transition" />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
