import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { api, getStoredToken, setStoredToken } from './lib/api';
import { stopAllAudio } from './lib/audio';
import type { ChatMessageItem, SessionInfo, User, UserSettings } from './lib/types';
import { Layout, type NavTab } from './components/Layout';
import { AuthPage } from './pages/AuthPage';
import { PracticePage } from './pages/PracticePage';
import { SessionDetailPage } from './pages/SessionDetailPage';
import { HistoryPage } from './pages/HistoryPage';
import { NotebookPage } from './pages/NotebookPage';
import { SettingsPage } from './pages/SettingsPage';

export function App() {
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [settings, setSettings] = useState<UserSettings | null>(null);

  const [tab, setTab] = useState<NavTab>('practice');
  const [viewingSessionId, setViewingSessionId] = useState<string | null>(null);

  const [activeSession, setActiveSession] = useState<SessionInfo | null>(null);
  const [activeMessages, setActiveMessages] = useState<ChatMessageItem[]>([]);
  const [pendingNotesCount, setPendingNotesCount] = useState(0);

  async function bootstrapSessionData() {
    const [s, active, notes] = await Promise.all([
      api.getSettings(),
      api.getActiveSession(),
      api.listNotes({ status: 'pending' }),
    ]);
    setSettings(s);
    setActiveSession(active.session);
    setActiveMessages(active.messages);
    setPendingNotesCount(notes.stats.pending);
  }

  useEffect(() => {
    const onUnauthorized = () => {
      stopAllAudio();
      setUser(null);
      setSettings(null);
      setActiveSession(null);
      setActiveMessages([]);
    };
    window.addEventListener('echotutor:unauthorized', onUnauthorized);

    (async () => {
      const token = getStoredToken();
      if (!token) {
        setBooting(false);
        return;
      }
      try {
        const me = await api.me();
        setUser(me.user);
        await bootstrapSessionData();
      } catch {
        setStoredToken('');
      } finally {
        setBooting(false);
      }
    })();

    return () => window.removeEventListener('echotutor:unauthorized', onUnauthorized);
  }, []);

  async function handleAuthenticated(authedUser: User) {
    setBooting(true);
    try {
      setUser(authedUser);
      await bootstrapSessionData();
    } finally {
      setBooting(false);
    }
  }

  async function handleLogout() {
    stopAllAudio();
    try {
      await api.logout();
    } catch {
      // ignore
    }
    setStoredToken('');
    setUser(null);
    setSettings(null);
    setActiveSession(null);
    setActiveMessages([]);
    setViewingSessionId(null);
  }

  async function refreshActiveAndNotes() {
    try {
      const [active, notes] = await Promise.all([
        api.getActiveSession(),
        api.listNotes({ status: 'pending' }),
      ]);
      setActiveSession(active.session);
      setActiveMessages(active.messages);
      setPendingNotesCount(notes.stats.pending);
    } catch {
      // ignore
    }
  }

  if (booting) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#F8F7F4]">
        <div className="flex flex-col items-center gap-3 text-stone-500">
          <Loader2 className="h-7 w-7 animate-spin text-indigo-600" />
          <span className="text-sm font-medium">正在同步你的口语私教数据...</span>
        </div>
      </div>
    );
  }

  if (!user || !settings) {
    return <AuthPage onAuthenticated={handleAuthenticated} />;
  }

  const activeProviderLabel = `${settings.activeProvider.toUpperCase()} · ${
    settings.providers[settings.activeProvider]?.model || '未配置'
  }`;

  return (
    <Layout
      activeTab={tab}
      onSelectTab={(next) => {
        stopAllAudio();
        setViewingSessionId(null);
        setTab(next);
        if (next === 'practice') {
          void refreshActiveAndNotes();
        }
      }}
      user={user}
      activeProviderLabel={activeProviderLabel}
      pendingNotesCount={pendingNotesCount}
      hasActiveSession={Boolean(activeSession)}
      onLogout={handleLogout}
    >
      {viewingSessionId ? (
        <SessionDetailPage
          sessionId={viewingSessionId}
          settings={settings}
          onBack={() => {
            stopAllAudio();
            setViewingSessionId(null);
          }}
          onNotesUpdated={() => {
            void refreshActiveAndNotes();
          }}
        />
      ) : tab === 'practice' ? (
        <PracticePage
          settings={settings}
          activeSession={activeSession}
          activeMessages={activeMessages}
          onSessionStarted={(session, messages) => {
            setActiveSession(session);
            setActiveMessages(messages);
          }}
          onMessagesAppended={(userMsg, assistantMsg, hadChineseNote) => {
            setActiveMessages((prev) => [...prev, userMsg, assistantMsg]);
            if (hadChineseNote) {
              setPendingNotesCount((c) => c + 1);
            }
          }}
          onSessionCompleted={(completedId) => {
            setActiveSession(null);
            setActiveMessages([]);
            setTab('history');
            setViewingSessionId(completedId);
            void refreshActiveAndNotes();
          }}
          onGoSettings={() => setTab('settings')}
        />
      ) : tab === 'history' ? (
        <HistoryPage
          onOpenReport={(id) => setViewingSessionId(id)}
          onResumeActive={() => {
            setViewingSessionId(null);
            setTab('practice');
            void refreshActiveAndNotes();
          }}
          onSessionsChanged={() => void refreshActiveAndNotes()}
        />
      ) : tab === 'notebook' ? (
        <NotebookPage
          settings={settings}
          onOpenSession={(id) => {
            if (activeSession?.id === id) {
              setTab('practice');
            } else {
              setViewingSessionId(id);
            }
          }}
          onStatsChanged={(pending) => setPendingNotesCount(pending)}
        />
      ) : (
        <SettingsPage
          user={user}
          settings={settings}
          onSettingsSaved={(updated) => setSettings(updated)}
          onLogout={handleLogout}
        />
      )}
    </Layout>
  );
}

export default App;
