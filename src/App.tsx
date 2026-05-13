import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

type Memo = {
  id: string;
  createdAt: number;
  text: string;
};

/** Minimal Web Speech types (keeps `tsc` happy across DOM lib variants). */
type VoiceRecognition = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onend: ((this: VoiceRecognition, ev: Event) => void) | null;
  onerror: ((this: VoiceRecognition, ev: VoiceRecognitionError) => void) | null;
  onresult: ((this: VoiceRecognition, ev: VoiceRecognitionResultEv) => void) | null;
  start(): void;
  stop(): void;
};

type VoiceRecognitionError = Event & {
  error: string;
  message: string;
};

type VoiceRecognitionResultEv = Event & {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      0: { transcript: string };
    };
  };
};

type VoiceRecognitionCtor = new () => VoiceRecognition;

const STORAGE_KEY = "voice-memo:list:v1";

/** Chinese (Mainland) — works well in Chrome / Edge with Web Speech API. */
const RECOGNITION_LANG = "zh-CN";

function loadMemos(): Memo[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isMemo);
  } catch {
    return [];
  }
}

function isMemo(x: unknown): x is Memo {
  if (!x || typeof x !== "object") return false;
  const o = x as Record<string, unknown>;
  return (
    typeof o.id === "string" &&
    typeof o.createdAt === "number" &&
    typeof o.text === "string"
  );
}

function getSpeechRecognitionCtor(): VoiceRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as Window &
    typeof globalThis & {
      SpeechRecognition?: VoiceRecognitionCtor;
      webkitSpeechRecognition?: VoiceRecognitionCtor;
    };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function mapSpeechServiceError(code: string, message: string): string {
  const zh =
    "语音识别服务暂时不可用，请检查网络或稍后再试。/ Speech service unavailable. Check your network and try again.";
  const base = message?.trim();
  switch (code) {
    case "not-allowed":
      return "麦克风权限被拒绝。请在 Chrome 或 Edge 地址栏左侧点击锁形图标 → 网站设置 → 麦克风 → 允许；或在 Windows 设置 → 隐私 → 麦克风中允许桌面应用访问。/ Microphone access denied. Allow microphone for this site in Chrome or Edge (lock icon → Site settings → Microphone).";
    case "service-not-allowed":
      return "浏览器禁止了语音识别服务（可能受策略或无痕模式影响）。请尝试普通窗口、允许麦克风，或更换网络。/ The browser blocked the speech service. Try a normal (non‑guest) window, allow microphone, or check network / policy.";
    case "audio-capture":
      return "无法捕获音频：请确认麦克风未被其他应用占用并已连接。/ Could not capture audio. Make sure the mic is connected and not in use by another app.";
    case "network":
      return zh;
    case "not-supported":
      return "当前环境不支持此语音识别请求。/ This recognition request is not supported in this environment.";
    default:
      return base || `语音识别错误：${code} / Speech error: ${code}`;
  }
}

async function requestMicAccess(): Promise<{ ok: true } | { ok: false; message: string }> {
  if (typeof window === "undefined") return { ok: true };
  if (!window.isSecureContext) {
    return {
      ok: false,
      message:
        "语音识别需要安全环境（https:// 或 http://localhost）。请用 Chrome / Edge 通过 https 或本机开发地址打开。/ Speech recognition requires HTTPS or localhost.",
    };
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    return { ok: true };
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((t) => t.stop());
    return { ok: true };
  } catch (err) {
    const name = err instanceof DOMException ? err.name : "";
    if (name === "NotAllowedError" || name === "PermissionDeniedError") {
      return {
        ok: false,
        message:
          "无法使用麦克风：请在浏览器提示中选择“允许”，或在网站设置中开启麦克风权限。/ Microphone permission denied. Choose “Allow” in the prompt or enable the mic in site settings.",
      };
    }
    if (name === "NotFoundError" || name === "DevicesNotFoundError") {
      return {
        ok: false,
        message: "未检测到麦克风设备。请连接麦克风后重试。/ No microphone found.",
      };
    }
    if (name === "SecurityError") {
      return {
        ok: false,
        message:
          "因安全限制无法访问麦克风。请使用 https 或 localhost。/ Security restrictions blocked microphone access. Use HTTPS or localhost.",
      };
    }
    return {
      ok: false,
      message:
        "无法打开麦克风，请检查系统与浏览器权限后重试。/ Could not open the microphone. Check OS and browser permissions.",
    };
  }
}

export default function App() {
  const [memos, setMemos] = useState<Memo[]>(() => loadMemos());
  const [query, setQuery] = useState("");
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [livePreview, setLivePreview] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");

  const [manualDraft, setManualDraft] = useState("");
  const manualDraftRef = useRef("");

  const wantListeningRef = useRef(false);
  const recognitionRef = useRef<VoiceRecognition | null>(null);
  const finalRef = useRef("");
  const interimRef = useRef("");

  const recognitionAvailable = getSpeechRecognitionCtor() !== null;
  const secureContext =
    typeof window !== "undefined" && window.isSecureContext;
  const canUseSpeech = recognitionAvailable && secureContext;

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(memos));
    } catch {
      /* ignore */
    }
  }, [memos]);

  useEffect(() => {
    if (editingId === null) {
      setEditDraft("");
    }
  }, [editingId]);

  const sorted = useMemo(
    () => [...memos].sort((a, b) => b.createdAt - a.createdAt),
    [memos]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sorted;
    return sorted.filter((m) => m.text.toLowerCase().includes(q));
  }, [sorted, query]);

  /** Oldest memo = 1, newest = largest; recomputes on load, new memo, or removal. */
  const memoRankById = useMemo(() => {
    const map = new Map<string, number>();
    const n = sorted.length;
    sorted.forEach((memo, index) => {
      map.set(memo.id, n - index);
    });
    return map;
  }, [sorted]);

  const addMemo = useCallback((text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    setMemos((prev) => [
      { id: crypto.randomUUID(), createdAt: Date.now(), text: trimmed },
      ...prev,
    ]);
  }, []);

  const saveEdit = useCallback(() => {
    if (!editingId) return;
    const trimmed = editDraft.trim();
    if (!trimmed) {
      setEditingId(null);
      return;
    }
    setMemos((prev) =>
      prev.map((m) => (m.id === editingId ? { ...m, text: trimmed } : m))
    );
    setEditingId(null);
  }, [editDraft, editingId]);

  const deleteMemo = useCallback((id: string) => {
    const ok = window.confirm(
      "确定删除这条备忘？删除后无法恢复。\n\nDelete this memo? This cannot be undone."
    );
    if (!ok) return;
    setMemos((prev) => prev.filter((m) => m.id !== id));
    setEditingId((eid) => (eid === id ? null : eid));
  }, []);

  const submitManualMemo = useCallback(() => {
    const t = manualDraftRef.current.trim();
    if (!t) return;
    addMemo(t);
    manualDraftRef.current = "";
    setManualDraft("");
  }, [addMemo]);

  const copyMemoText = useCallback(async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      window.alert("无法复制到剪贴板 / Could not copy to clipboard.");
    }
  }, []);

  const exportMemosToTxt = useCallback(() => {
    if (sorted.length === 0) return;
    const chronological = [...sorted].sort((a, b) => a.createdAt - b.createdAt);
    const stamp = new Date().toISOString().slice(0, 19).replace("T", " ");
    const header = `Voice Memo export — ${stamp}\n\n`;
    const body = chronological
      .map((m) => {
        const rank = memoRankById.get(m.id) ?? 0;
        const when = new Date(m.createdAt).toLocaleString(undefined, {
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hour12: false,
        });
        return `${rank}. ${when}\n${m.text.trimEnd()}`;
      })
      .join("\n\n");
    const blob = new Blob([header + body + "\n"], {
      type: "text/plain;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `voice-memos-${new Date().toISOString().slice(0, 10)}.txt`;
    a.rel = "noopener";
    a.click();
    URL.revokeObjectURL(url);
  }, [memoRankById, sorted]);

  const bindRestartOnEnd = useCallback((recognition: VoiceRecognition) => {
    recognition.onend = () => {
      if (!wantListeningRef.current) return;
      try {
        recognition.start();
      } catch {
        window.setTimeout(() => {
          if (!wantListeningRef.current) return;
          try {
            recognition.start();
          } catch {
            setError(
              "无法继续保持监听，请停止后重新开始。/ Could not keep listening. Stop and try again."
            );
            wantListeningRef.current = false;
            recognitionRef.current = null;
            setListening(false);
            setLivePreview("");
          }
        }, 150);
      }
    };
  }, []);

  const startListening = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setError(
        "当前浏览器不支持 Web Speech API。/ This browser does not support the Web Speech API."
      );
      return;
    }
    if (!window.isSecureContext) {
      setError(
        "需要 https 或 localhost 才能使用麦克风与语音识别。/ HTTPS or localhost is required."
      );
      return;
    }
    setError(null);
    setLivePreview("");
    finalRef.current = "";
    interimRef.current = "";

    const recognition = new Ctor();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = RECOGNITION_LANG;

    recognition.onresult = (event: VoiceRecognitionResultEv) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const chunk = event.results[i];
        const piece = chunk[0]?.transcript ?? "";
        if (chunk.isFinal) {
          finalRef.current += piece;
        } else {
          interim += piece;
        }
      }
      interimRef.current = interim;
      const combined = (finalRef.current + interim).trim();
      setLivePreview(combined);
    };

    recognition.onerror = (event: VoiceRecognitionError) => {
      if (
        event.error === "aborted" ||
        event.error === "no-speech" ||
        event.error === "canceled"
      ) {
        return;
      }
      const msg = mapSpeechServiceError(event.error, event.message);
      setError(msg);
      wantListeningRef.current = false;
      recognitionRef.current = null;
      setListening(false);
      setLivePreview("");
    };

    bindRestartOnEnd(recognition);
    recognitionRef.current = recognition;
    wantListeningRef.current = true;
    setListening(true);

    try {
      recognition.start();
    } catch {
      setError(
        "无法启动语音识别，请稍后重试。/ Could not start speech recognition."
      );
      wantListeningRef.current = false;
      recognitionRef.current = null;
      setListening(false);
      setLivePreview("");
    }
  }, [bindRestartOnEnd]);

  const stopListening = useCallback((): Promise<string> => {
    return new Promise((resolve) => {
      wantListeningRef.current = false;
      const r = recognitionRef.current;
      if (!r) {
        const text = (finalRef.current + interimRef.current).trim();
        finalRef.current = "";
        interimRef.current = "";
        setListening(false);
        setLivePreview("");
        resolve(text);
        return;
      }

      let settled = false;
      let timeoutId = 0;
      const finish = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeoutId);
        const text = (finalRef.current + interimRef.current).trim();
        finalRef.current = "";
        interimRef.current = "";
        recognitionRef.current = null;
        setListening(false);
        setLivePreview("");
        resolve(text);
      };

      r.onend = finish;
      try {
        r.stop();
      } catch {
        finish();
        return;
      }
      timeoutId = window.setTimeout(finish, 800);
    });
  }, []);

  const handleMic = useCallback(async () => {
    if (!canUseSpeech) return;
    if (listening) {
      const text = await stopListening();
      addMemo(text);
      return;
    }
    const mic = await requestMicAccess();
    if (!mic.ok) {
      setError(mic.message);
      return;
    }
    setError(null);
    startListening();
  }, [addMemo, canUseSpeech, listening, startListening, stopListening]);

  return (
    <div className="flex min-h-[100dvh] flex-col bg-[#F2F2F7]">
      <header className="sticky top-0 z-20 border-b border-black/[0.06] bg-[#F2F2F7]/95 px-4 pb-3 pt-[calc(0.5rem+env(safe-area-inset-top))] backdrop-blur-md sm:px-5">
        <div className="flex items-end justify-between gap-3 px-1 pb-2">
          <h1 className="text-[34px] font-bold leading-none tracking-tight text-black">
            Voice Memos
          </h1>
          <button
            type="button"
            onClick={exportMemosToTxt}
            disabled={sorted.length === 0}
            className="shrink-0 rounded-full px-3 py-1.5 text-[14px] font-semibold text-[#007AFF] transition active:bg-blue-50/80 disabled:cursor-not-allowed disabled:text-neutral-300"
          >
            导出 · Export
          </button>
        </div>
        <label className="relative block">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 transition-opacity duration-200">
            <SearchGlyph className="h-[18px] w-[18px]" />
          </span>
          <input
            type="search"
            enterKeyHint="search"
            placeholder="Search · 搜索"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full rounded-[10px] border border-transparent bg-white/90 py-2.5 pl-10 pr-3 text-[17px] text-black shadow-sm shadow-black/[0.04] outline-none ring-0 transition-[box-shadow,transform] duration-200 placeholder:text-neutral-400 focus:border-neutral-200 focus:shadow-md focus:shadow-black/[0.06]"
          />
        </label>
      </header>

      <main className="flex-1 px-3 pb-[13.5rem] pt-2 sm:px-4">
        {!recognitionAvailable && (
          <div className="mb-3 space-y-2 rounded-xl border border-amber-100 bg-amber-50 px-4 py-3 text-[15px] leading-relaxed text-amber-950 transition-opacity duration-300">
            <p className="font-semibold">
              无法使用浏览器语音识别 / Speech recognition unavailable
            </p>
            <p>
              当前浏览器未提供 Web Speech API（SpeechRecognition）。请在桌面端使用
              <strong className="font-semibold"> Google Chrome </strong>或
              <strong className="font-semibold"> Microsoft Edge </strong>
              （Chromium），并确保为较新版本。
            </p>
            <p className="text-amber-900/90">
              This page needs the Web Speech API. On desktop, use an up‑to‑date
              <strong className="font-semibold"> Chrome </strong>or
              <strong className="font-semibold"> Edge </strong>
              . You can later add a server API (e.g. Whisper) as a fallback.
            </p>
          </div>
        )}

        {recognitionAvailable && !secureContext && (
          <div className="mb-3 space-y-2 rounded-xl border border-amber-100 bg-amber-50 px-4 py-3 text-[15px] leading-relaxed text-amber-950">
            <p className="font-semibold">需要安全连接 / Secure connection required</p>
            <p>
              Chrome 与 Edge 仅在 <strong>https://</strong> 或{" "}
              <strong>http://localhost</strong>{" "}
              下允许麦克风与语音识别。请通过安全地址重新打开本页。
            </p>
            <p className="text-amber-900/90">
              Chrome and Edge only expose the microphone and speech recognition on
              HTTPS or localhost. Open this app over a secure URL.
            </p>
          </div>
        )}

        {error && (
          <p
            role="alert"
            className="mb-3 rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-[15px] leading-relaxed text-red-900 transition-opacity duration-300"
          >
            {error}
          </p>
        )}

        {filtered.length === 0 ? (
          <p className="px-2 pt-10 text-center text-[17px] text-neutral-400 transition-opacity duration-300">
            {query.trim()
              ? "没有匹配的备忘 / No memos match your search."
              : "点击底部麦克风录音，或在下方手动输入备忘。/ Record with the mic below, or type a memo manually."}
          </p>
        ) : (
          <ul className="overflow-hidden rounded-xl bg-white shadow-sm shadow-black/[0.06]">
            {filtered.map((memo, i) => (
              <MemoRow
                key={memo.id}
                memo={memo}
                rank={memoRankById.get(memo.id) ?? 0}
                animDelayMs={Math.min(i, 8) * 35}
                isEditing={editingId === memo.id}
                editDraft={editDraft}
                onDraftChange={setEditDraft}
                onEdit={() => {
                  setEditingId(memo.id);
                  setEditDraft(memo.text);
                }}
                onSave={saveEdit}
                onCancel={() => setEditingId(null)}
                onDelete={() => deleteMemo(memo.id)}
                onCopy={() => copyMemoText(memo.text)}
              />
            ))}
          </ul>
        )}
      </main>

      {listening && (
        <div
          className="fixed inset-x-0 z-[15] flex justify-center px-4 pb-2 motion-safe:animate-memo-in"
          style={{
            bottom: "calc(19.5rem + env(safe-area-inset-bottom))",
          }}
          role="status"
          aria-live="polite"
        >
          <div className="w-full max-w-md rounded-2xl border border-red-100 bg-white/95 px-4 py-3 shadow-xl shadow-red-900/10 backdrop-blur-md">
            <div className="flex items-center gap-3">
              <span className="relative flex h-4 w-4 shrink-0">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-70" />
                <span className="relative inline-flex h-4 w-4 rounded-full bg-red-600 ring-2 ring-red-200" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[15px] font-bold leading-tight text-red-700">
                  正在录音 · Recording
                </p>
                <p className="text-[12px] font-medium text-red-500/90">
                  zh-CN · 点击红色按钮停止并保存 / Tap the red button to stop and save
                </p>
              </div>
            </div>
            {livePreview ? (
              <p className="mt-2 line-clamp-4 border-t border-red-50 pt-2 text-[15px] leading-snug text-neutral-800">
                {livePreview}
              </p>
            ) : (
              <p className="mt-2 text-[13px] text-neutral-400">
                开始说话后，实时文字会显示在这里。/ Live text appears here as you speak.
              </p>
            )}
          </div>
        </div>
      )}

      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-10 flex flex-col items-center bg-gradient-to-t from-[#F2F2F7] via-[#F2F2F7]/98 to-transparent pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-10">
        <div className="pointer-events-auto mb-2 w-full max-w-lg px-4">
          <div className="rounded-2xl border border-black/[0.06] bg-white px-3 py-2.5 shadow-md shadow-black/[0.07]">
            <label htmlFor="manual-memo" className="sr-only">
              Type a memo and press Enter to save
            </label>
            <textarea
              id="manual-memo"
              rows={2}
              value={manualDraft}
              enterKeyHint="done"
              onChange={(e) => {
                const v = e.target.value;
                manualDraftRef.current = v;
                setManualDraft(v);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  submitManualMemo();
                }
              }}
              placeholder="输入备忘，按 Enter 保存，Shift+Enter 换行 / Type, Enter to save, Shift+Enter newline"
              className="w-full resize-none bg-transparent text-[17px] leading-snug text-black outline-none placeholder:text-neutral-400"
            />
            <p className="mt-1 text-[12px] text-neutral-400">
              Enter 保存 · Shift+Enter 换行 · Save / newline
            </p>
            <div className="mt-2 flex items-center justify-end border-t border-neutral-100 pt-2">
              <button
                type="button"
                onClick={submitManualMemo}
                disabled={!manualDraft.trim()}
                className="rounded-[10px] bg-[#007AFF] px-4 py-2 text-[15px] font-semibold text-white shadow-sm transition active:opacity-90 disabled:cursor-not-allowed disabled:bg-neutral-300 disabled:opacity-50"
              >
                添加 · Add
              </button>
            </div>
          </div>
        </div>
        <div className="pointer-events-auto flex flex-col items-center px-6">
          <div className="relative flex h-[92px] w-[92px] items-center justify-center">
            {listening && (
              <>
                <span
                  aria-hidden
                  className="pointer-events-none absolute inset-0 rounded-full bg-red-500 motion-safe:animate-mic-glow"
                />
                <span
                  aria-hidden
                  className="pointer-events-none absolute inset-0 rounded-full border-[3px] border-red-500 motion-safe:animate-mic-ripple"
                />
                <span
                  aria-hidden
                  className="pointer-events-none absolute inset-[-6px] rounded-full border-2 border-red-400/60 motion-safe:animate-mic-ripple motion-safe:[animation-delay:0.4s]"
                />
              </>
            )}
            <button
              type="button"
              aria-pressed={listening}
              aria-label={
                listening ? "停止录音并保存 / Stop and save" : "开始录音 / Start recording"
              }
              disabled={!canUseSpeech}
              onClick={handleMic}
              className={`relative z-[1] flex h-[72px] w-[72px] items-center justify-center rounded-full text-white shadow-lg transition-[transform,background-color] duration-200 ease-out active:scale-[0.92] disabled:cursor-not-allowed disabled:bg-neutral-300 disabled:shadow-none ${
                listening
                  ? "bg-red-600 shadow-red-900/35 motion-safe:animate-mic-pulse"
                  : "bg-black shadow-black/25"
              }`}
              data-recording={listening || undefined}
            >
              {listening ? (
                <span className="h-6 w-6 rounded-md bg-white shadow-inner shadow-black/10" />
              ) : (
                <MicGlyph className="h-9 w-9" />
              )}
            </button>
          </div>
          <p
            className={`mt-2 max-w-[16rem] text-center text-[13px] font-medium transition-colors duration-200 ${
              listening ? "text-red-600" : "text-neutral-500"
            }`}
          >
            {listening
              ? "录音中 — 点按钮结束 / Recording — tap button to finish"
              : "点按开始 · 中文语音 / Tap to start · Chinese (zh-CN)"}
          </p>
        </div>
      </div>
    </div>
  );
}

function MemoRow({
  memo,
  rank,
  animDelayMs,
  isEditing,
  editDraft,
  onDraftChange,
  onEdit,
  onSave,
  onCancel,
  onDelete,
  onCopy,
}: {
  memo: Memo;
  rank: number;
  animDelayMs: number;
  isEditing: boolean;
  editDraft: string;
  onDraftChange: (v: string) => void;
  onEdit: () => void;
  onSave: () => void;
  onCancel: () => void;
  onDelete: () => void;
  onCopy: () => void;
}) {
  if (isEditing) {
    return (
      <li
        className={`border-b border-neutral-100 px-3 py-3 last:border-b-0 motion-safe:animate-memo-in motion-safe:[animation-delay:${animDelayMs}ms]`}
      >
        <div className="flex items-start justify-between gap-2">
          <p className="text-[13px] font-medium tabular-nums text-neutral-400">
            {formatTime(memo.createdAt)}
          </p>
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-lg px-2.5 py-1.5 text-[15px] font-medium text-neutral-500 transition active:bg-neutral-100"
            >
              取消
            </button>
            <button
              type="button"
              onClick={onSave}
              className="rounded-lg px-2.5 py-1.5 text-[15px] font-semibold text-[#007AFF] transition active:bg-blue-50/80"
            >
              完成
            </button>
          </div>
        </div>
        <div className="mt-2 flex gap-2 text-[17px] leading-snug">
          <span className="min-w-[1.75rem] shrink-0 pt-2 text-right text-[16px] font-semibold tabular-nums text-neutral-400 sm:min-w-[2.25rem]">
            {rank}.
          </span>
          <textarea
            autoFocus
            value={editDraft}
            onChange={(e) => onDraftChange(e.target.value)}
            rows={4}
            className="min-h-[5.5rem] w-full resize-y rounded-xl border border-neutral-200/90 bg-neutral-50 px-3 py-2.5 text-[17px] leading-snug text-black shadow-inner shadow-black/[0.02] outline-none transition focus:border-neutral-300 focus:bg-white"
            aria-label="Edit memo text"
          />
        </div>
      </li>
    );
  }

  return (
    <li
      className={`border-b border-neutral-100 px-3 py-3.5 transition-colors duration-200 last:border-b-0 active:bg-neutral-50/80 motion-safe:animate-memo-in motion-safe:[animation-delay:${animDelayMs}ms]`}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-[13px] font-medium tabular-nums text-neutral-400">
          {formatTime(memo.createdAt)}
        </p>
        <div className="-mr-0.5 flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            onClick={onCopy}
            aria-label="Copy memo text"
            title="Copy"
            className="rounded-full p-2 text-neutral-400 transition hover:text-neutral-600 active:bg-neutral-100"
          >
            <CopyGlyph className="h-[18px] w-[18px]" />
          </button>
          <button
            type="button"
            onClick={onEdit}
            aria-label="Edit memo"
            title="Edit"
            className="rounded-full p-2 text-neutral-400 transition hover:text-neutral-600 active:bg-neutral-100"
          >
            <EditGlyph className="h-[18px] w-[18px]" />
          </button>
          <button
            type="button"
            onClick={onDelete}
            aria-label="Delete memo"
            title="Delete"
            className="rounded-full p-2 text-neutral-400 transition hover:text-red-500 active:bg-red-50/90"
          >
            <TrashGlyph className="h-[18px] w-[18px]" />
          </button>
        </div>
      </div>
      <div className="mt-0.5 flex gap-2.5 pr-1 text-[17px] leading-snug">
        <span className="min-w-[1.75rem] shrink-0 pt-[1px] text-right text-[16px] font-semibold tabular-nums text-neutral-400 sm:min-w-[2.25rem]">
          {rank}.
        </span>
        <p className="min-w-0 flex-1 text-pretty text-black">{memo.text}</p>
      </div>
    </li>
  );
}

function CopyGlyph({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
      <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
    </svg>
  );
}

function EditGlyph({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </svg>
  );
}

function TrashGlyph({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M3 6h18" />
      <path d="M8 6V4h8v2" />
      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
      <path d="M10 11v6M14 11v6" />
    </svg>
  );
}

function SearchGlyph({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      aria-hidden
    >
      <circle cx="11" cy="11" r="7" />
      <path d="m21 21-4.3-4.3" />
    </svg>
  );
}

function MicGlyph({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 1 0-6 0v6a3 3 0 0 0 3 3Z" />
      <path d="M19 10v1a7 7 0 0 1-14 0v-1" />
      <path d="M12 19v3" />
    </svg>
  );
}
