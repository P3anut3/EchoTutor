import React, { useEffect, useState } from 'react';
import {
  BookMarked,
  ChevronRight,
  Clock,
  Loader2,
  MessageSquare,
  Play,
  Trash2,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatRelativeTime } from '../lib/audio';
import type { SessionInfo } from '../lib/types';

interface Props {
  onOpenReport: (sessionId: string) => void;
  onResumeActive: () => void;
  onSessionsChanged: () => void;
}

export const HistoryPage: React.FC<Props> = ({
  onOpenReport,
  onResumeActive,
  onSessionsChanged,
}) => {
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function load() {
    setLoading(true);
    setError('');
    try {
      const res = await api.listSessions();
      setSessions(res.sessions);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载历史记录失败');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function handleDelete(e: React.MouseEvent, id: string) {
    e.stopPropagation();
    if (!window.confirm('确定删除这轮对话记录（包含对应的录音和分析报告）吗？')) return;
    try {
      await api.deleteSession(id);
      setSessions((prev) => prev.filter((s) => s.id !== id));
      onSessionsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除失败');
    }
  }

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 md:px-8 md:py-8">
      <div className="mx-auto max-w-3xl space-y-5">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-stone-900">历史对话与复盘报告</h2>
          <p className="mt-1 text-sm text-stone-500">
            所有设备上的每一轮完整练习记录与分析报告都在这里同步保存。
          </p>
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
        ) : sessions.length === 0 ? (
          <div className="rounded-3xl border border-stone-200 bg-white p-10 text-center">
            <Clock className="mx-auto h-10 w-10 text-stone-300" />
            <h3 className="mt-3 text-base font-bold text-stone-800">还没有练习记录</h3>
            <p className="mt-1 text-xs text-stone-500">去「口语练习」开启你的第一轮沉浸式英文对话吧！</p>
          </div>
        ) : (
          <div className="space-y-3">
            {sessions.map((s) => {
              const isActive = s.status === 'active';
              return (
                <div
                  key={s.id}
                  onClick={() => (isActive ? onResumeActive() : onOpenReport(s.id))}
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
                          进行中（点击继续）
                        </span>
                      ) : (
                        s.overallScore !== null &&
                        s.overallScore !== undefined && (
                          <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-bold text-indigo-700 border border-indigo-200/60 tabular-nums">
                            {s.overallScore} 分
                          </span>
                        )
                      )}
                      <h3 className="truncate text-sm font-bold text-stone-900">{s.title}</h3>
                    </div>

                    {s.reportSummary && !isActive && (
                      <p className="mt-1.5 text-xs text-stone-600 line-clamp-2 leading-relaxed">
                        {s.reportSummary}
                      </p>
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

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => handleDelete(e, s.id)}
                      className="rounded-full p-2 text-stone-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                      title="删除本轮记录"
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
