import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Download,
  KeyRound,
  Loader2,
  LogOut,
  Mic,
  Save,
  Volume2,
  Wifi,
} from 'lucide-react';
import { api } from '../lib/api';
import { playEnglishText } from '../lib/audio';
import type { User, UserSettings, WhisperStatus } from '../lib/types';

interface Props {
  user: User;
  settings: UserSettings;
  onSettingsSaved: (updated: UserSettings) => void;
  onLogout: () => void;
}

const MODEL_PRESETS: Record<'deepseek' | 'openai' | 'gemini' | 'custom', string[]> = {
  deepseek: ['deepseek-chat', 'deepseek-reasoner'],
  openai: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini'],
  gemini: ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-2.5-flash'],
  custom: [],
};

const SPEED_OPTIONS = [
  { value: '-20%', label: '0.8x 慢速（推荐入门）' },
  { value: '-10%', label: '0.9x 稍慢清晰' },
  { value: '+0%', label: '1.0x 正常语速' },
  { value: '+15%', label: '1.15x 偏快挑战' },
];

export const SettingsPage: React.FC<Props> = ({ user, settings, onSettingsSaved, onLogout }) => {
  const [activeProvider, setActiveProvider] = useState<'deepseek' | 'openai' | 'gemini' | 'custom'>(
    settings.activeProvider
  );
  const [editingTab, setEditingTab] = useState<'deepseek' | 'openai' | 'gemini' | 'custom'>(
    settings.activeProvider
  );

  const [providerForms, setProviderForms] = useState({
    deepseek: {
      baseUrl: settings.providers.deepseek.baseUrl,
      model: settings.providers.deepseek.model,
      apiKey: '',
    },
    openai: {
      baseUrl: settings.providers.openai.baseUrl,
      model: settings.providers.openai.model,
      apiKey: '',
    },
    gemini: {
      baseUrl: settings.providers.gemini?.baseUrl || 'https://generativelanguage.googleapis.com/v1beta/openai',
      model: settings.providers.gemini?.model || 'gemini-4-hydrogen',
      apiKey: '',
    },
    custom: {
      baseUrl: settings.providers.custom.baseUrl,
      model: settings.providers.custom.model,
      apiKey: '',
    },
  });

  const [sttMode, setSttMode] = useState(settings.sttMode);
  const [localWhisperModel, setLocalWhisperModel] = useState(settings.sttConfig.localModel);
  const [sttApiBaseUrl, setSttApiBaseUrl] = useState(settings.sttConfig.apiBaseUrl);
  const [sttApiModel, setSttApiModel] = useState(settings.sttConfig.apiModel);
  const [sttApiKey, setSttApiKey] = useState('');

  const [ttsMode, setTtsMode] = useState(settings.ttsMode);
  const [ttsVoice, setTtsVoice] = useState(settings.ttsVoice);
  const [ttsRate, setTtsRate] = useState(settings.ttsRate);
  const [ttsApiBaseUrl, setTtsApiBaseUrl] = useState(settings.ttsConfig.apiBaseUrl);
  const [ttsApiModel, setTtsApiModel] = useState(settings.ttsConfig.apiModel);
  const [ttsApiVoice, setTtsApiVoice] = useState(settings.ttsConfig.apiVoice);
  const [ttsApiKey, setTtsApiKey] = useState('');

  const [englishLevel, setEnglishLevel] = useState(settings.englishLevel);
  const [autoPlayAudio, setAutoPlayAudio] = useState(settings.autoPlayAudio);

  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState('');
  const [error, setError] = useState('');

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [fetchedModels, setFetchedModels] = useState<string[]>([]);

  const [whisperStatus, setWhisperStatus] = useState<WhisperStatus>(settings.meta.whisperStatus);
  const [previewingVoice, setPreviewingVoice] = useState(false);

  useEffect(() => {
    let timer: number | null = null;
    if (whisperStatus.state === 'loading') {
      timer = window.setInterval(() => {
        api
          .getSttStatus()
          .then((st) => setWhisperStatus(st))
          .catch(() => {});
      }, 2500);
    }
    return () => {
      if (timer) window.clearInterval(timer);
    };
  }, [whisperStatus.state]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    setSaveMsg('');
    try {
      const updated = await api.updateSettings({
        activeProvider,
        providers: {
          deepseek: {
            baseUrl: providerForms.deepseek.baseUrl,
            model: providerForms.deepseek.model,
            ...(providerForms.deepseek.apiKey.trim()
              ? { apiKey: providerForms.deepseek.apiKey.trim() }
              : {}),
          },
          openai: {
            baseUrl: providerForms.openai.baseUrl,
            model: providerForms.openai.model,
            ...(providerForms.openai.apiKey.trim()
              ? { apiKey: providerForms.openai.apiKey.trim() }
              : {}),
          },
          gemini: {
            baseUrl: providerForms.gemini.baseUrl,
            model: providerForms.gemini.model,
            ...(providerForms.gemini.apiKey.trim()
              ? { apiKey: providerForms.gemini.apiKey.trim() }
              : {}),
          },
          custom: {
            baseUrl: providerForms.custom.baseUrl,
            model: providerForms.custom.model,
            ...(providerForms.custom.apiKey.trim()
              ? { apiKey: providerForms.custom.apiKey.trim() }
              : {}),
          },
        },
        sttMode,
        sttConfig: {
          localModel: localWhisperModel,
          apiBaseUrl: sttApiBaseUrl,
          apiModel: sttApiModel,
          ...(sttApiKey.trim() ? { apiKey: sttApiKey.trim() } : {}),
        },
        ttsMode,
        ttsVoice,
        ttsRate,
        ttsConfig: {
          apiBaseUrl: ttsApiBaseUrl,
          apiModel: ttsApiModel,
          apiVoice: ttsApiVoice,
          ...(ttsApiKey.trim() ? { apiKey: ttsApiKey.trim() } : {}),
        },
        englishLevel,
        autoPlayAudio,
      });

      onSettingsSaved(updated);
      setProviderForms((prev) => ({
        deepseek: { ...prev.deepseek, apiKey: '' },
        openai: { ...prev.openai, apiKey: '' },
        gemini: { ...prev.gemini, apiKey: '' },
        custom: { ...prev.custom, apiKey: '' },
      }));
      setSttApiKey('');
      setTtsApiKey('');
      setSaveMsg('设置已保存并同步到云端服务器！');
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  }

  async function handleTestConnection() {
    setTesting(true);
    setTestResult(null);
    const form = providerForms[editingTab];
    try {
      const res = await api.testLlm({
        provider: editingTab,
        baseUrl: form.baseUrl,
        model: form.model,
        apiKey: form.apiKey.trim() || undefined,
      });
      setTestResult({
        ok: true,
        text: `连接成功 (${res.latencyMs}ms)：${res.reply}`,
      });
    } catch (err) {
      setTestResult({
        ok: false,
        text: err instanceof Error ? err.message : '连接失败',
      });
    } finally {
      setTesting(false);
    }
  }

  async function handleFetchModels() {
    setFetchingModels(true);
    setTestResult(null);
    const form = providerForms[editingTab];
    try {
      const res = await api.listModels({
        provider: editingTab,
        baseUrl: form.baseUrl,
        apiKey: form.apiKey.trim() || undefined,
      });
      setFetchedModels(res.models);
      if (res.models.length === 0) {
        setTestResult({ ok: false, text: '该接口未返回模型列表，请手动填写模型名' });
      } else {
        setTestResult({ ok: true, text: `已拉取 ${res.models.length} 个可用模型，点击下方标签可直接选用` });
      }
    } catch (err) {
      setTestResult({
        ok: false,
        text: err instanceof Error ? err.message : '拉取模型列表失败',
      });
    } finally {
      setFetchingModels(false);
    }
  }

  async function handlePreloadWhisper() {
    try {
      const st = await api.preloadWhisper(localWhisperModel);
      setWhisperStatus(st);
    } catch (err) {
      setError(err instanceof Error ? err.message : '预热失败');
    }
  }

  async function handlePreviewVoice() {
    setPreviewingVoice(true);
    try {
      await playEnglishText(
        "Hello! I'm your personal English tutor. Let's have a fun and natural conversation today.",
        ttsMode,
        () => setPreviewingVoice(false)
      );
    } catch {
      setPreviewingVoice(false);
    }
  }

  const currentEditForm = providerForms[editingTab];
  const savedProviderMeta = settings.providers[editingTab];

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6 md:px-8 md:py-8">
      <form onSubmit={handleSave} className="mx-auto max-w-3xl space-y-6 pb-10">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-2xl font-bold tracking-tight text-stone-900">API 与语音设置</h2>
            <p className="mt-1 text-sm text-stone-500">
              兼容 DeepSeek、OpenAI、Google Gemini 及任意 OpenAI 协议接口；配置加密保存并多端同步。
            </p>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="md:hidden inline-flex items-center gap-1 rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-medium text-stone-600 cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            退出 ({user.username})
          </button>
        </div>

        {/* Section 1: LLM API Configuration */}
        <section className="rounded-3xl border border-stone-200 bg-white p-5 sm:p-6 shadow-xs space-y-4">
          <div className="flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-indigo-600" />
            <h3 className="text-base font-bold text-stone-900">大模型 API 配置（对话与复盘引擎）</h3>
          </div>

          {/* Active provider selector */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(
              [
                { id: 'deepseek', label: 'DeepSeek', sub: '高性价比中文强' },
                { id: 'openai', label: 'OpenAI', sub: 'GPT-4o 系列' },
                { id: 'gemini', label: 'Google Gemini', sub: '谷歌原生兼容' },
                { id: 'custom', label: '自定义兼容', sub: 'Ollama / 中转等' },
              ] as const
            ).map((p) => {
              const isSelectedForEdit = editingTab === p.id;
              const isCurrentlyActive = activeProvider === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setEditingTab(p.id);
                    setActiveProvider(p.id);
                    setTestResult(null);
                    setFetchedModels([]);
                  }}
                  className={`relative rounded-2xl border p-3 text-left transition cursor-pointer ${
                    isSelectedForEdit
                      ? 'border-indigo-600 bg-indigo-50/70 ring-1 ring-indigo-600'
                      : 'border-stone-200 bg-stone-50/50 hover:bg-stone-100/70'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-sm font-bold text-stone-900">{p.label}</span>
                    {isCurrentlyActive && (
                      <span className="rounded-full bg-indigo-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                        使用中
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-[11px] text-stone-500">{p.sub}</p>
                </button>
              );
            })}
          </div>

          <div className="space-y-3 rounded-2xl bg-stone-50/80 p-4 border border-stone-200/70">
            <div>
              <label className="mb-1 block text-xs font-semibold text-stone-600">API Base URL</label>
              <input
                type="url"
                value={currentEditForm.baseUrl}
                onChange={(e) =>
                  setProviderForms((prev) => ({
                    ...prev,
                    [editingTab]: { ...prev[editingTab], baseUrl: e.target.value },
                  }))
                }
                placeholder={
                  editingTab === 'deepseek'
                    ? 'https://api.deepseek.com/v1'
                    : editingTab === 'openai'
                      ? 'https://api.openai.com/v1'
                      : editingTab === 'gemini'
                        ? 'https://generativelanguage.googleapis.com/v1beta/openai'
                        : 'https://your-provider.com/v1'
                }
                className="w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm text-stone-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-xs font-semibold text-stone-600">API Key</label>
                {savedProviderMeta.hasApiKey && (
                  <span className="text-[11px] text-emerald-700 font-medium">
                    已保存：{savedProviderMeta.apiKeyMasked}（留空保持不变）
                  </span>
                )}
              </div>
              <input
                type="password"
                value={currentEditForm.apiKey}
                onChange={(e) =>
                  setProviderForms((prev) => ({
                    ...prev,
                    [editingTab]: { ...prev[editingTab], apiKey: e.target.value },
                  }))
                }
                placeholder={
                  savedProviderMeta.hasApiKey
                    ? '如需更换请输入新的 API Key，否则留空'
                    : `输入你的 ${editingTab.toUpperCase()} API Key (sk-...)`
                }
                className="w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm text-stone-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-stone-600">模型名称 (Model)</label>
                <button
                  type="button"
                  disabled={fetchingModels}
                  onClick={handleFetchModels}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:text-indigo-800 disabled:opacity-50 cursor-pointer"
                >
                  {fetchingModels && <Loader2 className="h-3 w-3 animate-spin" />}
                  <span>拉取该 Key 可用模型</span>
                </button>
              </div>
              <input
                type="text"
                value={currentEditForm.model}
                onChange={(e) =>
                  setProviderForms((prev) => ({
                    ...prev,
                    [editingTab]: { ...prev[editingTab], model: e.target.value },
                  }))
                }
                placeholder="例如 deepseek-chat / gpt-4o-mini / gemini-4-hydrogen"
                className="w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-sm text-stone-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100"
              />
              {(fetchedModels.length > 0 || MODEL_PRESETS[editingTab].length > 0) && (
                <div className="mt-2 flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
                  {(fetchedModels.length > 0 ? fetchedModels : MODEL_PRESETS[editingTab]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() =>
                        setProviderForms((prev) => ({
                          ...prev,
                          [editingTab]: { ...prev[editingTab], model: m },
                        }))
                      }
                      className={`rounded-full px-2.5 py-0.5 text-xs font-medium border cursor-pointer ${
                        currentEditForm.model === m
                          ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                          : 'border-stone-200 bg-white text-stone-600 hover:bg-stone-100'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                disabled={testing}
                onClick={handleTestConnection}
                className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-white px-3.5 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50 cursor-pointer"
              >
                {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wifi className="h-3.5 w-3.5" />}
                <span>测试 {editingTab.toUpperCase()} 连通性</span>
              </button>

              {testResult && (
                <span
                  className={`text-xs font-medium ${
                    testResult.ok ? 'text-emerald-700' : 'text-rose-600'
                  }`}
                >
                  {testResult.text}
                </span>
              )}
            </div>
          </div>
        </section>

        {/* Section 2: Speech Recognition (STT) */}
        <section className="rounded-3xl border border-stone-200 bg-white p-5 sm:p-6 shadow-xs space-y-4">
          <div className="flex items-center gap-2">
            <Mic className="h-5 w-5 text-indigo-600" />
            <h3 className="text-base font-bold text-stone-900">语音识别（听懂你的中英文混说）</h3>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {(
              [
                {
                  id: 'local-whisper',
                  title: '本地 Whisper（免费）',
                  desc: '服务器本地运行，零额外费用，支持中英混说',
                },
                {
                  id: 'whisper-api',
                  title: 'Whisper 兼容 API',
                  desc: '支持 OpenAI / Groq / 自建 Whisper 接口',
                },
                {
                  id: 'browser',
                  title: '浏览器语音识别',
                  desc: '不占服务器 CPU，但对中英混说支持较弱',
                },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSttMode(opt.id)}
                className={`rounded-2xl border p-3 text-left transition cursor-pointer ${
                  sttMode === opt.id
                    ? 'border-indigo-600 bg-indigo-50/70 ring-1 ring-indigo-600'
                    : 'border-stone-200 bg-stone-50/40 hover:bg-stone-100/60'
                }`}
              >
                <p className="text-sm font-bold text-stone-900">{opt.title}</p>
                <p className="mt-1 text-[11px] text-stone-500">{opt.desc}</p>
              </button>
            ))}
          </div>

          {sttMode === 'local-whisper' && (
            <div className="space-y-3 rounded-2xl bg-stone-50 p-4 border border-stone-200/70">
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-600">本地 Whisper 模型</label>
                <select
                  value={localWhisperModel}
                  onChange={(e) => setLocalWhisperModel(e.target.value)}
                  className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-900 focus:border-indigo-500 focus:outline-none"
                >
                  <option value="onnx-community/whisper-base">
                    whisper-base（轻量快速，约 150MB，适合 2核2G 服务器）
                  </option>
                  <option value="onnx-community/whisper-small">
                    whisper-small（中英混说更精准，约 450MB，建议 4G+ 内存）
                  </option>
                </select>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white px-3.5 py-2.5 border border-stone-200">
                <div className="flex items-center gap-2 text-xs text-stone-600">
                  <Cpu className="h-4 w-4 text-indigo-600 shrink-0" />
                  <span>{whisperStatus.message}</span>
                </div>
                <button
                  type="button"
                  disabled={whisperStatus.state === 'loading'}
                  onClick={handlePreloadWhisper}
                  className="inline-flex items-center gap-1 rounded-lg bg-stone-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-stone-800 disabled:opacity-50 cursor-pointer"
                >
                  {whisperStatus.state === 'loading' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  <span>{whisperStatus.state === 'ready' ? '已就绪' : '预下载/预热模型'}</span>
                </button>
              </div>
            </div>
          )}

          {sttMode === 'whisper-api' && (
            <div className="space-y-3 rounded-2xl bg-stone-50 p-4 border border-stone-200/70">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-600">STT Base URL</label>
                  <input
                    type="url"
                    value={sttApiBaseUrl}
                    onChange={(e) => setSttApiBaseUrl(e.target.value)}
                    placeholder="https://api.openai.com/v1"
                    className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-600">STT 模型名</label>
                  <input
                    type="text"
                    value={sttApiModel}
                    onChange={(e) => setSttApiModel(e.target.value)}
                    placeholder="whisper-1"
                    className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-600">
                  STT API Key（留空则自动复用上方 OpenAI API Key）
                </label>
                <input
                  type="password"
                  value={sttApiKey}
                  onChange={(e) => setSttApiKey(e.target.value)}
                  placeholder={
                    settings.sttConfig.hasApiKey
                      ? `已保存：${settings.sttConfig.apiKeyMasked}`
                      : '可选，如使用 Groq / 独立 Whisper 接口请填写'
                  }
                  className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm"
                />
              </div>
            </div>
          )}
        </section>

        {/* Section 3: Tutor Voice (TTS) */}
        <section className="rounded-3xl border border-stone-200 bg-white p-5 sm:p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Volume2 className="h-5 w-5 text-indigo-600" />
              <h3 className="text-base font-bold text-stone-900">私教朗读语音（TTS）</h3>
            </div>
            <button
              type="button"
              disabled={previewingVoice}
              onClick={handlePreviewVoice}
              className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 cursor-pointer"
            >
              {previewingVoice ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Volume2 className="h-3.5 w-3.5" />}
              <span>试听当前声音</span>
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'edge-tts', label: '免费 Edge 语音', sub: '拟真度高·零费用' },
                { id: 'openai-tts', label: 'OpenAI TTS', sub: '需 OpenAI 额度' },
                { id: 'browser', label: '浏览器朗读', sub: '纯本地极速' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setTtsMode(opt.id)}
                className={`rounded-2xl border p-3 text-left transition cursor-pointer ${
                  ttsMode === opt.id
                    ? 'border-indigo-600 bg-indigo-50/70 ring-1 ring-indigo-600'
                    : 'border-stone-200 bg-stone-50/40 hover:bg-stone-100/60'
                }`}
              >
                <p className="text-sm font-bold text-stone-900">{opt.label}</p>
                <p className="mt-0.5 text-[11px] text-stone-500">{opt.sub}</p>
              </button>
            ))}
          </div>

          {ttsMode === 'edge-tts' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-2xl bg-stone-50 p-4 border border-stone-200/70">
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-600">私教音色（美音 / 英音）</label>
                <select
                  value={ttsVoice}
                  onChange={(e) => setTtsVoice(e.target.value)}
                  className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-900"
                >
                  {settings.meta.voices.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-600">朗读语速</label>
                <select
                  value={ttsRate}
                  onChange={(e) => setTtsRate(e.target.value)}
                  className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-900"
                >
                  {SPEED_OPTIONS.map((sp) => (
                    <option key={sp.value} value={sp.value}>
                      {sp.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {ttsMode === 'openai-tts' && (
            <div className="space-y-3 rounded-2xl bg-stone-50 p-4 border border-stone-200/70">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-600">TTS Base URL</label>
                  <input
                    type="url"
                    value={ttsApiBaseUrl}
                    onChange={(e) => setTtsApiBaseUrl(e.target.value)}
                    className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-600">模型</label>
                  <input
                    type="text"
                    value={ttsApiModel}
                    onChange={(e) => setTtsApiModel(e.target.value)}
                    className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-600">音色</label>
                  <input
                    type="text"
                    value={ttsApiVoice}
                    onChange={(e) => setTtsApiVoice(e.target.value)}
                    placeholder="alloy / nova / shimmer"
                    className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <input
                type="password"
                value={ttsApiKey}
                onChange={(e) => setTtsApiKey(e.target.value)}
                placeholder="TTS API Key（留空自动复用 OpenAI Key）"
                className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm"
              />
            </div>
          )}

          <div className="flex items-center justify-between pt-1">
            <div>
              <p className="text-sm font-semibold text-stone-800">私教回复后自动朗读</p>
              <p className="text-xs text-stone-500">模拟真实口语对话节奏，也可随时手动点播</p>
            </div>
            <label className="relative inline-flex cursor-pointer items-center">
              <input
                type="checkbox"
                checked={autoPlayAudio}
                onChange={(e) => setAutoPlayAudio(e.target.checked)}
                className="peer sr-only"
              />
              <div className="h-6 w-11 rounded-full bg-stone-300 peer-checked:bg-indigo-600 after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:transition-all peer-checked:after:translate-x-5" />
            </label>
          </div>

          <div className="flex items-center justify-between border-t border-stone-100 pt-3">
            <div>
              <p className="text-sm font-semibold text-stone-800">默认口语难度</p>
              <p className="text-xs text-stone-500">开启新对话时的默认私教难度</p>
            </div>
            <select
              value={englishLevel}
              onChange={(e) => setEnglishLevel(e.target.value as 'beginner' | 'intermediate' | 'advanced')}
              className="rounded-xl border border-stone-200 bg-stone-50 px-3 py-1.5 text-sm font-medium text-stone-800"
            >
              <option value="beginner">入门 A2</option>
              <option value="intermediate">日常 B1-B2</option>
              <option value="advanced">进阶 C1</option>
            </select>
          </div>
        </section>

        {error && (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
            {error}
          </div>
        )}

        {saveMsg && (
          <div className="flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            <span>{saveMsg}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={saving}
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-indigo-600 py-3.5 text-sm font-bold text-white shadow-md shadow-indigo-200 transition hover:bg-indigo-700 disabled:opacity-60 cursor-pointer"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          <span>{saving ? '保存中...' : '保存设置并同步所有设备'}</span>
        </button>
      </form>
    </div>
  );
};
