import React from 'react';
import { BookMarked, Clock, LogOut, Mic, Settings, Sparkles } from 'lucide-react';
import type { User } from '../lib/types';

export type NavTab = 'practice' | 'history' | 'notebook' | 'settings';

interface Props {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  user: User;
  activeProviderLabel: string;
  pendingNotesCount: number;
  hasActiveSession: boolean;
  onLogout: () => void;
  children: React.ReactNode;
}

export const Layout: React.FC<Props> = ({
  activeTab,
  onSelectTab,
  user,
  activeProviderLabel,
  pendingNotesCount,
  hasActiveSession,
  onLogout,
  children,
}) => {
  const navItems: Array<{ id: NavTab; label: string; icon: React.ReactNode; badge?: number; dot?: boolean }> = [
    { id: 'practice', label: '口语练习', icon: <Mic className="h-5 w-5" />, dot: hasActiveSession },
    { id: 'history', label: '历史报告', icon: <Clock className="h-5 w-5" /> },
    {
      id: 'notebook',
      label: '中文复盘本',
      icon: <BookMarked className="h-5 w-5" />,
      badge: pendingNotesCount > 0 ? pendingNotesCount : undefined,
    },
    { id: 'settings', label: 'API 设置', icon: <Settings className="h-5 w-5" /> },
  ];

  return (
    <div className="flex h-full w-full flex-col md:flex-row bg-[#F8F7F4]">
      {/* Desktop Left Sidebar */}
      <aside className="hidden md:flex md:w-64 md:flex-col md:border-r md:border-stone-200/90 md:bg-white">
        <div className="flex items-center gap-3 px-5 py-5 border-b border-stone-100">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-sm">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-bold tracking-tight text-stone-900">EchoTutor</h1>
            <p className="text-xs text-stone-500">AI 英语口语私教</p>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-medium transition cursor-pointer ${
                  active
                    ? 'bg-indigo-50 text-indigo-700'
                    : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900'
                }`}
              >
                <span className="flex items-center gap-3">
                  {item.icon}
                  <span>{item.label}</span>
                </span>
                {item.badge !== undefined && (
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
                    {item.badge}
                  </span>
                )}
                {item.dot && !item.badge && (
                  <span className="h-2 w-2 rounded-full bg-emerald-500" title="有进行中的对话" />
                )}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-stone-100 p-4 space-y-3">
          <div className="rounded-xl bg-stone-50 px-3 py-2.5 border border-stone-200/70">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-stone-800 truncate">{user.username}</span>
              <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">
                多端已同步
              </span>
            </div>
            <p className="mt-1 text-[11px] text-stone-500 truncate">当前引擎：{activeProviderLabel}</p>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-stone-200 px-3 py-2 text-xs font-medium text-stone-600 hover:bg-stone-50 hover:text-stone-900 cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            退出登录
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex min-h-0 flex-1 flex-col overflow-hidden">{children}</main>

      {/* Mobile Bottom Navigation */}
      <nav className="flex md:hidden items-center justify-around border-t border-stone-200 bg-white/95 backdrop-blur px-2 pt-1.5 safe-bottom">
        {navItems.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`relative flex flex-1 flex-col items-center gap-0.5 rounded-xl py-1 text-[11px] font-medium transition cursor-pointer ${
                active ? 'text-indigo-600' : 'text-stone-500'
              }`}
            >
              <div className="relative">
                {item.icon}
                {item.badge !== undefined && (
                  <span className="absolute -right-2.5 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] font-bold text-white">
                    {item.badge > 99 ? '99+' : item.badge}
                  </span>
                )}
                {item.dot && !item.badge && (
                  <span className="absolute -right-1 -top-0.5 h-2 w-2 rounded-full bg-emerald-500 ring-2 ring-white" />
                )}
              </div>
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
