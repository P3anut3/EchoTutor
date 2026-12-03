import React, { useEffect, useRef, useState } from 'react';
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

const LAST_SESSION_KEY = 'echotutor_last_active_session_id';

export function App() {
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [settings, setSettings] = useState<UserSettings | null>(null);

  const [tab, setTab] = useState<NavTab>('practice');
  const [viewingSessionId, setViewingSessionId] = useState<string | null>(null);

  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [currentSession, setCurrentSession] = useState<SessionInfo | null>(null);
  const [currentMessages, setCurrentMessages] = useState<ChatMessageItem[]>([]);
  const [loadingSession, setLoadingSession] = useState(false);
  const [creatingNew, setCreatingNew] = useState(false);
  const [pendingNotesCount, setPendingNotesCount] = useState(0);

  const currentSessionIdRef = useRef<string | null>(null);
  const loadSeqRef = useRef(0);

  useEffect(() => {
    currentSessionIdRef.current = currentSession?.id ?? null;
  }, [currentSession?.id]);

  async function loadSpecificActiveSession(sessionId: string) {
    const seq = ++loadSeqRef.current;
    setLoadingSession(true);
    setCreatingNew(false);
    try {
      const detail = await api.getSessionDetail(sessionId);
      if (seq !== loadSeqRef.current) return; // Ignore stale out-of-order response
      if (detail.session.status === 'active') {
        setCurrentSession(detail.session);
        setCurrentMessages(detail.messages);
        localStorage.setItem(LAST_SESSION_KEY, detail.session.id);
      } else {
        // Already completed on another device -> view its dedicated report!
        setViewingSessionId(detail.session.id);
      }
    } finally {
      if (seq === loadSeqRef.current) {
        setLoadingSession(false);
      }
    }
  }

  async function refreshSessionsAndNotes(): Promise<SessionInfo[]> {
    const [sessRes, notesRes] = await Promise.all([
      api.listSessions(),
      api.listNotes({ status: 'pending' }),
    ]);
    setSessions(sessRes.sessions);
    setPendingNotesCount(notesRes.stats.pending);
    return sessRes.sessions;
  }

  async function bootstrapSessionData() {
    const [s, allSessions] = await Promise.all([api.getSettings(), refreshSessionsAndNotes()]);
    setSettings(s);

    const activeList = allSessions.filter((item) => item.status === 'active');
    if (activeList.length > 0) {
      const savedId = localStorage.getItem(LAST_SESSION_KEY);
      const preferred = activeList.find((item) => item.id === savedId) || activeList[0];
      await loadSpecificActiveSession(preferred.id);
    } else {
      setCurrentSession(null);
      setCurrentMessages([]);
      setCreatingNew(true);
    }
  }

  useEffect(() => {
    const onUnauthorized = () => {
      stopAllAudio();
      setUser(null);
      setSettings(null);
      setSessions([]);
      setCurrentSession(null);
      setCurrentMessages([]);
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
    localStorage.removeItem(LAST_SESSION_KEY);
    setUser(null);
    setSettings(null);
    setSessions([]);
    setCurrentSession(null);
    setCurrentMessages([]);
    setViewingSessionId(null);
  }

  async function handleRenameSession(sessionId: string, title: string) {
    const res = await api.renameSession(sessionId, title);
    setSessions((prev) =>
      prev.map((s) => (s.id === sessionId ? { ...s, title: res.title, updatedAt: res.updatedAt } : s))
    );
    setCurrentSession((prev) =>
      prev && prev.id === sessionId ? { ...prev, title: res.title, updatedAt: res.updatedAt } : prev
    );
  }

  function handleOpenActiveSession(sessionId: string) {
    stopAllAudio();
    setViewingSessionId(null);
    setTab('practice');
    void loadSpecificActiveSession(sessionId);
  }

  function handleStartNewView() {
    stopAllAudio();
    setViewingSessionId(null);
    setTab('practice');
    setCreatingNew(true);
  }

  function handleOpenReport(sessionId: string) {
    stopAllAudio();
    setViewingSessionId(sessionId);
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
  const activeSessionsCount = sessions.filter((s) => s.status === 'active').length;

  return (
    <Layout
      activeTab={tab}
      onSelectTab={(next) => {
        stopAllAudio();
        setViewingSessionId(null);
        setTab(next);
        if (next === 'practice' || next === 'history') {
          void refreshSessionsAndNotes().then((list) => {
            if (next === 'practice' && !creatingNew && currentSessionIdRef.current) {
              const stillActive = list.find(
                (s) => s.id === currentSessionIdRef.current && s.status === 'active'
              );
              if (stillActive) {
                void loadSpecificActiveSession(stillActive.id);
              } else {
                const nextActive = list.find((s) => s.status === 'active');
                if (nextActive) {
                  void loadSpecificActiveSession(nextActive.id);
                } else {
                  setCurrentSession(null);
                  setCurrentMessages([]);
                  setCreatingNew(true);
                }
              }
            }
          });
        }
      }}
      user={user}
      activeProviderLabel={activeProviderLabel}
      pendingNotesCount={pendingNotesCount}
      activeSessionsCount={activeSessionsCount}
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
          onSessionRenamed={handleRenameSession}
          onNotesUpdated={() => {
            void refreshSessionsAndNotes();
          }}
        />
      ) : tab === 'practice' ? (
        <PracticePage
          settings={settings}
          sessions={sessions}
          activeSession={currentSession}
          activeMessages={currentMessages}
          loadingSession={loadingSession}
          creatingNew={creatingNew}
          onStartNewView={handleStartNewView}
          onSelectActiveSession={handleOpenActiveSession}
          onOpenReport={handleOpenReport}
          onSessionStarted={(session, messages) => {
            setCurrentSession(session);
            setCurrentMessages(messages);
            setCreatingNew(false);
            localStorage.setItem(LAST_SESSION_KEY, session.id);
            void refreshSessionsAndNotes();
          }}
          onMessagesAppended={(sessionId, userMsg, assistantMsg, hadChineseNote) => {
            if (currentSessionIdRef.current === sessionId) {
              setCurrentMessages((prev) => [...prev, userMsg, assistantMsg]);
            }
            if (hadChineseNote) {
              setPendingNotesCount((c) => c + 1);
            }
            void refreshSessionsAndNotes();
          }}
          onSessionRenamed={handleRenameSession}
          onSessionCompleted={(completedId) => {
            if (currentSessionIdRef.current === completedId) {
              setCurrentSession(null);
              setCurrentMessages([]);
              localStorage.removeItem(LAST_SESSION_KEY);
            }
            setTab('history');
            setViewingSessionId(completedId);
            void refreshSessionsAndNotes();
          }}
          onGoSettings={() => setTab('settings')}
        />
      ) : tab === 'history' ? (
        <HistoryPage
          sessions={sessions}
          onRefresh={() => void refreshSessionsAndNotes()}
          onStartNew={handleStartNewView}
          onOpenActiveSession={handleOpenActiveSession}
          onOpenReport={handleOpenReport}
          onRenameSession={handleRenameSession}
          onSessionDeleted={(deletedId) => {
            if (currentSessionIdRef.current === deletedId) {
              setCurrentSession(null);
              setCurrentMessages([]);
              setCreatingNew(true);
            }
            void refreshSessionsAndNotes();
          }}
        />
      ) : tab === 'notebook' ? (
        <NotebookPage
          settings={settings}
          onOpenSession={(id, sessionStatus) => {
            if (sessionStatus === 'active') {
              handleOpenActiveSession(id);
            } else {
              handleOpenReport(id);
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
