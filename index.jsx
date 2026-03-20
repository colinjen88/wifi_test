import React, { useEffect, useMemo, useRef, useState } from "react";

const MAX_HISTORY = 60;
const PING_INTERVAL = 1000;
const PING_TIMEOUT = 3000;
const PING_URL = "https://www.google.com/favicon.ico";
const SPEED_TEST_URL = "https://speed.cloudflare.com/__down?bytes=3000000";
const SPEED_SAMPLES = 3;

function calcStats(pingData) {
  if (!pingData.length) return null;

  const valid = pingData.filter((item) => item.success).map((item) => item.time);
  const failed = pingData.length - valid.length;

  if (!valid.length) {
    return { current: null, avg: 0, jitter: 0, min: 0, max: 0, p95: 0, loss: 100 };
  }

  const avg = valid.reduce((sum, value) => sum + value, 0) / valid.length;
  const min = Math.min(...valid);
  const max = Math.max(...valid);
  const sorted = [...valid].sort((a, b) => a - b);
  const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
  const last = pingData[pingData.length - 1];

  let jitterSum = 0;
  for (let i = 1; i < valid.length; i += 1) {
    jitterSum += Math.abs(valid[i] - valid[i - 1]);
  }

  return {
    current: last.success ? Math.round(last.time) : null,
    avg: Math.round(avg),
    jitter: Math.round(valid.length > 1 ? jitterSum / (valid.length - 1) : 0),
    min: Math.round(min),
    max: Math.round(max),
    p95: Math.round(p95),
    loss: Math.round((failed / pingData.length) * 100)
  };
}

function diagnose(stats, count) {
  if (!stats || count < 5) return null;

  if (stats.loss > 10) {
    return {
      level: "danger",
      title: "封包遺失偏高",
      reason: `${stats.loss}% 的樣本失敗，連線可能有明顯中斷或干擾。`,
      tips: ["先靠近路由器再測一次。", "避免擁擠的 2.4GHz 頻段。", "檢查是否有人大量上傳或下載。"]
    };
  }

  if (stats.jitter > 80) {
    return {
      level: "danger",
      title: "延遲波動非常大",
      reason: `抖動約 ${stats.jitter}ms，影音通話與遊戲體感會很差。`,
      tips: ["優先改連 5GHz。", "檢查 AP 附近是否有遮蔽物或干擾源。", "排除背景下載或雲端同步。"]
    };
  }

  if (stats.loss > 2 || stats.p95 > stats.avg * 2.5 || stats.avg > 120 || stats.jitter > 30) {
    return {
      level: "warning",
      title: "網路品質有波動",
      reason: `平均 ${stats.avg}ms、P95 ${stats.p95}ms、抖動 ${stats.jitter}ms，已開始影響穩定性。`,
      tips: ["改在離 AP 更近的位置測試。", "若第一跳就高延遲，問題多半在 WiFi 或本地網路。", "可再用 PingPlotter 或 WinMTR 拆分問題來源。"]
    };
  }

  return {
    level: "good",
    title: "目前狀況穩定",
    reason: `平均 ${stats.avg}ms、抖動 ${stats.jitter}ms、遺失 ${stats.loss}%，整體表現正常。`,
    tips: ["若只在特定時段變差，可將不同時段結果存檔比較。"]
  };
}

function StatCard({ label, value, unit, warn, danger }) {
  const tone =
    value === null || value === undefined || value === "-" ? "text-slate-400"
    : value > danger ? "text-red-500"
    : value > warn ? "text-amber-500"
    : "text-green-600";

  return (
    <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-center">
      <div className="mb-2 text-xs font-bold tracking-wide text-slate-500">{label}</div>
      <div className={`text-3xl font-black ${tone}`}>
        {value ?? "-"}
        <span className="ml-1 text-xs font-semibold text-slate-400">{unit}</span>
      </div>
    </div>
  );
}

function PingChart({ pingData }) {
  const grid = [100, 200, 300];

  return (
    <div className="rounded-3xl border border-slate-200 bg-gradient-to-b from-white to-slate-50 p-4">
      <div className="grid grid-cols-[40px_minmax(0,1fr)] gap-3">
        <div className="relative h-44 text-xs text-slate-400">
          {grid.map((value) => (
            <div
              key={value}
              className="absolute right-0 translate-y-1/2"
              style={{ bottom: `${(value / 300) * 100}%` }}
            >
              {value}
            </div>
          ))}
        </div>

        <div className="relative flex h-44 items-end gap-1 overflow-hidden border-b border-slate-300 px-1">
          {grid.map((value) => (
            <div
              key={value}
              className="absolute inset-x-0 border-t border-dashed border-slate-200"
              style={{ bottom: `${(value / 300) * 100}%` }}
            />
          ))}
          <div
            className="absolute inset-x-0 border-t border-dashed border-amber-300"
            style={{ bottom: "50%" }}
          />

          {pingData.length === 0 ? (
            <div className="absolute inset-0 grid place-items-center text-sm text-slate-400">
              尚未開始監測
            </div>
          ) : (
            pingData.map((point, index) => {
              const height = point.success ? Math.min((point.time / 300) * 100, 100) : 100;
              const tone = !point.success
                ? "bg-red-500"
                : point.time > 200
                ? "bg-red-400"
                : point.time > 100
                ? "bg-amber-400"
                : "bg-green-500";

              return (
                <div
                  key={`${index}-${point.time}`}
                  className={`min-w-0 flex-1 rounded-t-md ${tone}`}
                  style={{ height: `${Math.max(height, 2)}%` }}
                  title={point.success ? `${Math.round(point.time)} ms` : "Timeout"}
                />
              );
            })
          )}
        </div>
      </div>

      <div className="mt-2 flex justify-between pl-11 text-xs text-slate-400">
        <span>舊樣本</span>
        <span className="text-amber-500">150ms 警戒線</span>
        <span>新樣本</span>
      </div>
    </div>
  );
}

function ToolCard({ title, platform, desc, tip }) {
  return (
    <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
      <h3 className="text-lg font-bold text-slate-800">{title}</h3>
      <div className="mt-1 text-xs font-bold uppercase tracking-wide text-slate-400">{platform}</div>
      <p className="mt-3 text-sm leading-6 text-slate-600">{desc}</p>
      <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600">
        {tip}
      </div>
    </div>
  );
}

function App() {
  const [isRunning, setIsRunning] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [pingData, setPingData] = useState([]);
  const [sessionName, setSessionName] = useState("");
  const [activeTab, setActiveTab] = useState("monitor");
  const [sessions, setSessions] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("wifi-test-sessions") || "[]");
    } catch {
      return [];
    }
  });
  const [netInfo, setNetInfo] = useState(null);
  const [speedTest, setSpeedTest] = useState({
    running: false,
    samples: [],
    result: null,
    progress: 0,
    error: null
  });

  const timerRef = useRef(null);
  const stats = useMemo(() => calcStats(pingData), [pingData]);
  const diagnosis = useMemo(() => diagnose(stats, pingData.length), [stats, pingData.length]);

  useEffect(() => {
    localStorage.setItem("wifi-test-sessions", JSON.stringify(sessions));
  }, [sessions]);

  useEffect(() => {
    const connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (!connection) return undefined;

    const updateNetworkInfo = () => {
      setNetInfo({
        effectiveType: (connection.effectiveType || "unknown").toUpperCase(),
        downlink: connection.downlink ?? null,
        rtt: connection.rtt ?? null
      });
    };

    updateNetworkInfo();
    connection.addEventListener("change", updateNetworkInfo);
    return () => connection.removeEventListener("change", updateNetworkInfo);
  }, []);

  useEffect(() => {
    if (!isRunning || isPaused) return undefined;

    let cancelled = false;

    const measurePing = async () => {
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), PING_TIMEOUT);
      const start = performance.now();

      try {
        await fetch(`${PING_URL}?_t=${Date.now()}`, {
          signal: controller.signal,
          cache: "no-store",
          mode: "no-cors"
        });
        return { success: true, time: performance.now() - start };
      } catch {
        return { success: false, time: PING_TIMEOUT };
      } finally {
        window.clearTimeout(timeoutId);
      }
    };

    const run = async () => {
      const result = await measurePing();
      if (cancelled) return;

      setPingData((prev) => {
        const next = [...prev, result];
        return next.length > MAX_HISTORY ? next.slice(-MAX_HISTORY) : next;
      });

      timerRef.current = window.setTimeout(run, PING_INTERVAL);
    };

    run();

    return () => {
      cancelled = true;
      window.clearTimeout(timerRef.current);
    };
  }, [isRunning, isPaused]);

  const startMonitor = () => {
    setPingData([]);
    setIsRunning(true);
    setIsPaused(false);
  };

  const stopMonitor = () => {
    setIsRunning(false);
    setIsPaused(false);
    window.clearTimeout(timerRef.current);
  };

  const togglePause = () => {
    setIsPaused((prev) => !prev);
    if (!isPaused) {
      window.clearTimeout(timerRef.current);
    }
  };

  const saveSession = () => {
    if (!stats || pingData.length < 5) return;

    setSessions((prev) => [
      {
        id: Date.now(),
        name: sessionName.trim() || `測試 ${prev.length + 1}`,
        stats,
        count: pingData.length,
        time: new Date().toLocaleTimeString("zh-TW", {
          hour: "2-digit",
          minute: "2-digit"
        })
      },
      ...prev
    ]);
    setSessionName("");
  };

  const runSpeedTest = async () => {
    setSpeedTest({ running: true, samples: [], result: null, progress: 5, error: null });
    const samples = [];

    for (let i = 0; i < SPEED_SAMPLES; i += 1) {
      setSpeedTest((prev) => ({ ...prev, progress: 5 + (i / SPEED_SAMPLES) * 85 }));

      try {
        const start = performance.now();
        const response = await fetch(`${SPEED_TEST_URL}&_t=${Date.now()}`, { cache: "no-store" });
        const blob = await response.blob();
        const seconds = (performance.now() - start) / 1000;
        const mbps = Number(((blob.size * 8) / seconds / (1024 * 1024)).toFixed(2));
        samples.push(mbps);
        setSpeedTest((prev) => ({ ...prev, samples: [...prev.samples, mbps] }));
      } catch {
        setSpeedTest({
          running: false,
          samples,
          result: null,
          progress: 0,
          error: "測速失敗。可能是跨來源限制、企業網路策略，或目前連線不穩定。"
        });
        return;
      }
    }

    const avg = Number((samples.reduce((sum, value) => sum + value, 0) / samples.length).toFixed(2));
    setSpeedTest({ running: false, samples, result: avg, progress: 100, error: null });
  };

  const speedSummary = useMemo(() => {
    const mbps = speedTest.result;
    if (mbps === null || mbps === undefined) return null;
    if (mbps < 5) {
      return {
        level: "danger",
        title: "速度偏低",
        text: `${mbps} Mbps 只夠基本瀏覽與低畫質影音。`
      };
    }
    if (mbps < 25) {
      return {
        level: "warning",
        title: "中等速度",
        text: `${mbps} Mbps 足夠日常使用，但多人共用或 4K 串流會開始吃力。`
      };
    }
    return {
      level: "good",
      title: "速度表現不錯",
      text: `${mbps} Mbps 已足夠大多數家庭場景，若體感仍差，問題更可能在延遲或穩定性。`
    };
  }, [speedTest.result]);

  const tabs = [
    { id: "monitor", label: "監測" },
    { id: "history", label: `歷史${sessions.length ? ` (${sessions.length})` : ""}` },
    { id: "speed", label: "測速" },
    { id: "guide", label: "工具建議" }
  ];

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top_left,rgba(29,78,216,0.12),transparent_24%),radial-gradient(circle_at_top_right,rgba(14,165,233,0.14),transparent_22%),linear-gradient(180deg,#eef4ff_0%,#f4f7fb_38%,#edf2f7_100%)] p-4 text-slate-800 md:p-8">
      <div className="mx-auto max-w-5xl overflow-hidden rounded-[28px] border border-slate-200 bg-white shadow-[0_24px_60px_rgba(15,23,42,0.14)]">
        <div className="grid gap-4 bg-gradient-to-br from-blue-700 via-blue-600 to-sky-500 p-7 text-white md:grid-cols-[minmax(0,1fr)_auto]">
          <div>
            <h1 className="text-3xl font-black md:text-4xl">WiFi 檢測面板</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-blue-100">
              持續觀察延遲、抖動、封包遺失，並用簡易下載測試快速判斷網路體感。
            </p>
          </div>

          <div className="text-sm text-blue-50 md:text-right">
            {netInfo ? (
              <>
                <div>連線型態 {netInfo.effectiveType}</div>
                <div>估計 {netInfo.downlink ?? "-"} Mbps / RTT {netInfo.rtt ?? "-"} ms</div>
              </>
            ) : (
              <div>Network API 資訊不可用</div>
            )}

            {isRunning && (
              <div className="mt-3 inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 font-semibold">
                <span className="h-2.5 w-2.5 rounded-full bg-white animate-pulse" />
                <span>{isPaused ? "已暫停" : "監測中"}</span>
              </div>
            )}
          </div>
        </div>

        <div className="flex overflow-x-auto border-b border-slate-200 bg-slate-50">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`border-b-2 px-5 py-4 text-sm font-bold transition-colors ${
                activeTab === tab.id
                  ? "border-blue-600 bg-blue-50 text-blue-700"
                  : "border-transparent text-slate-500 hover:bg-slate-100"
              }`}
              onClick={() => setActiveTab(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {activeTab === "monitor" && (
          <div className="space-y-6 p-6">
            <div className="grid gap-3 md:grid-cols-3">
              <StatCard label="目前延遲" value={stats ? stats.current : "-"} unit="ms" warn={100} danger={200} />
              <StatCard label="平均延遲" value={stats ? stats.avg : "-"} unit="ms" warn={100} danger={200} />
              <StatCard label="抖動" value={stats ? stats.jitter : "-"} unit="ms" warn={30} danger={80} />
              <StatCard label="最低延遲" value={stats ? stats.min : "-"} unit="ms" warn={50} danger={100} />
              <StatCard label="P95 延遲" value={stats ? stats.p95 : "-"} unit="ms" warn={150} danger={300} />
              <StatCard label="封包遺失" value={stats ? stats.loss : "-"} unit="%" warn={2} danger={10} />
            </div>

            <div>
              <div className="mb-3 text-xs font-black uppercase tracking-[0.18em] text-slate-400">
                最近 {MAX_HISTORY} 筆延遲樣本
              </div>
              <PingChart pingData={pingData} />
            </div>

            {diagnosis && (
              <div
                className={`rounded-3xl border p-5 ${
                  diagnosis.level === "danger"
                    ? "border-red-200 bg-red-50 text-red-800"
                    : diagnosis.level === "warning"
                    ? "border-amber-200 bg-amber-50 text-amber-800"
                    : "border-green-200 bg-green-50 text-green-800"
                }`}
              >
                <h3 className="text-lg font-bold">{diagnosis.title}</h3>
                <p className="mt-1 text-sm leading-6">{diagnosis.reason}</p>
                <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">
                  {diagnosis.tips.map((tip) => (
                    <li key={tip}>{tip}</li>
                  ))}
                </ul>
              </div>
            )}

            {pingData.length >= 5 && (
              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="text"
                  value={sessionName}
                  onChange={(event) => setSessionName(event.target.value)}
                  onKeyDown={(event) => event.key === "Enter" && saveSession()}
                  placeholder="輸入這次測試名稱，例如 客廳晚上 8 點"
                  className="min-w-[220px] flex-1 rounded-2xl border border-slate-200 px-4 py-3 outline-none ring-0 focus:border-blue-300"
                />
                <button
                  type="button"
                  onClick={saveSession}
                  className="rounded-full bg-blue-100 px-5 py-3 font-bold text-blue-700 transition hover:bg-blue-200"
                >
                  儲存結果
                </button>
              </div>
            )}

            <div className="flex flex-wrap justify-center gap-3">
              {!isRunning ? (
                <button
                  type="button"
                  onClick={startMonitor}
                  className="rounded-full bg-blue-600 px-8 py-3 font-black text-white transition hover:bg-blue-700"
                >
                  開始監測
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={togglePause}
                    className={`rounded-full px-6 py-3 font-black transition ${
                      isPaused
                        ? "bg-blue-600 text-white hover:bg-blue-700"
                        : "bg-amber-100 text-amber-800 hover:bg-amber-200"
                    }`}
                  >
                    {isPaused ? "繼續" : "暫停"}
                  </button>
                  <button
                    type="button"
                    onClick={stopMonitor}
                    className="rounded-full bg-slate-200 px-6 py-3 font-black text-slate-800 transition hover:bg-slate-300"
                  >
                    停止
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {activeTab === "history" && (
          <div className="space-y-4 p-6">
            {sessions.length === 0 ? (
              <div className="rounded-3xl border border-dashed border-slate-200 py-16 text-center text-slate-400">
                還沒有儲存的測試紀錄。
              </div>
            ) : (
              <>
                {sessions.map((session) => {
                  const width = Math.max(
                    (session.stats.avg / Math.max(...sessions.map((item) => item.stats.avg), 1)) * 100,
                    10
                  );
                  const tone =
                    session.stats.avg > 150 ? "bg-red-500" : session.stats.avg > 80 ? "bg-amber-500" : "bg-green-500";

                  return (
                    <div key={session.id} className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <div className="font-bold text-slate-800">{session.name}</div>
                          <div className="text-sm text-slate-400">
                            {session.time} ・ {session.count} 筆樣本
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setSessions((prev) => prev.filter((item) => item.id !== session.id))}
                          className="rounded-full bg-slate-100 px-4 py-2 text-sm font-bold text-slate-600 transition hover:bg-red-100 hover:text-red-700"
                        >
                          刪除
                        </button>
                      </div>

                      <div className="mt-4 h-8 overflow-hidden rounded-full bg-slate-100">
                        <div
                          className={`flex h-full items-center px-4 text-sm font-black text-white ${tone}`}
                          style={{ width: `${width}%` }}
                        >
                          {session.stats.avg} ms
                        </div>
                      </div>

                      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-sm text-slate-500">
                        <span>抖動 {session.stats.jitter}ms</span>
                        <span>P95 {session.stats.p95}ms</span>
                        <span>遺失 {session.stats.loss}%</span>
                        <span>最低 {session.stats.min}ms</span>
                        <span>最高 {session.stats.max}ms</span>
                      </div>
                    </div>
                  );
                })}

                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={() => setSessions([])}
                    className="rounded-full bg-red-50 px-5 py-3 text-sm font-bold text-red-700 transition hover:bg-red-100"
                  >
                    清除全部歷史
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {activeTab === "speed" && (
          <div className="space-y-6 p-6 text-center">
            <div
              className="mx-auto grid h-40 w-40 place-items-center rounded-full"
              style={{
                background: `radial-gradient(circle at center, white 0 48%, transparent 49%), conic-gradient(#2563eb ${speedTest.progress}%, #dbeafe 0%)`
              }}
            >
              <div className="grid h-28 w-28 place-items-center rounded-full bg-white shadow-inner">
                <div className="text-3xl font-black text-blue-700">
                  {speedTest.result ?? (speedTest.running ? "..." : "--")}
                </div>
              </div>
            </div>

            <div>
              <h2 className="text-2xl font-black text-slate-800">下載測試</h2>
              <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-slate-500">
                向 Cloudflare 下載 {SPEED_SAMPLES} 次 3MB 檔案，估算可感知下載速度。
              </p>
            </div>

            {speedTest.samples.length > 0 && (
              <div className="flex flex-wrap justify-center gap-4 text-sm text-slate-500">
                {speedTest.samples.map((sample, index) => (
                  <div key={`${sample}-${index}`} className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
                    樣本 {index + 1}
                    <div className="font-black text-slate-800">{sample} Mbps</div>
                  </div>
                ))}
              </div>
            )}

            {speedSummary && !speedTest.running && (
              <div
                className={`mx-auto max-w-2xl rounded-3xl border p-5 text-left ${
                  speedSummary.level === "danger"
                    ? "border-red-200 bg-red-50 text-red-800"
                    : speedSummary.level === "warning"
                    ? "border-amber-200 bg-amber-50 text-amber-800"
                    : "border-green-200 bg-green-50 text-green-800"
                }`}
              >
                <h3 className="text-lg font-bold">{speedSummary.title}</h3>
                <p className="mt-1 text-sm leading-6">{speedSummary.text}</p>
              </div>
            )}

            {speedTest.error && (
              <div className="mx-auto max-w-2xl rounded-3xl border border-red-200 bg-red-50 p-5 text-left text-sm leading-6 text-red-800">
                {speedTest.error}
              </div>
            )}

            <div className="flex justify-center">
              <button
                type="button"
                disabled={speedTest.running}
                onClick={runSpeedTest}
                className={`rounded-full px-10 py-3 font-black transition ${
                  speedTest.running
                    ? "cursor-not-allowed bg-slate-200 text-slate-500"
                    : "bg-blue-600 text-white hover:bg-blue-700"
                }`}
              >
                {speedTest.running
                  ? `測速中 (${speedTest.samples.length}/${SPEED_SAMPLES})`
                  : "開始測速"}
              </button>
            </div>
          </div>
        )}

        {activeTab === "guide" && (
          <div className="space-y-5 p-6">
            <div className="rounded-3xl border border-green-200 bg-green-50 p-5 text-green-800">
              <h2 className="text-lg font-bold">什麼時候要用外部工具</h2>
              <p className="mt-2 text-sm leading-6">
                這個頁面適合先做快速判斷。若要查出是 WiFi、路由器、ISP 還是上游節點造成問題，建議再搭配下面工具。
              </p>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <ToolCard
                title="WiFi Analyzer"
                platform="Android"
                desc="查看周遭基地台、頻道重疊、訊號強度與干擾狀況，判斷 2.4GHz 是否過度擁擠。"
                tip="優先看你所在位置的訊號強度與頻道使用率，2.4GHz 常見建議是 1、6、11。"
              />
              <ToolCard
                title="iPerf3"
                platform="Windows / macOS / Linux"
                desc="測區網實際吞吐量，能把 WiFi 本地問題與 ISP 外網問題拆開來看。"
                tip="最佳做法是在有線端跑 server，WiFi 裝置跑 client，先量內網再量外網。"
              />
              <ToolCard
                title="PingPlotter / WinMTR"
                platform="Windows / macOS"
                desc="追蹤每一跳的延遲與丟包，適合查間歇性高延遲、路由異常或 ISP 問題。"
                tip="如果第一跳就波動很大，通常先回頭查 WiFi 或本地網路。"
              />
              <ToolCard
                title="NetSpot / Acrylic WiFi"
                platform="Windows / macOS"
                desc="做現場訊號熱點分析，適合檢查遮蔽物、死角與 AP 佈建位置是否合理。"
                tip="若同房間與隔牆後差異很大，常見原因是材質阻擋或 AP 位置偏低。"
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default App;
