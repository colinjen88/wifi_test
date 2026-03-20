const MAX_HISTORY = 60;
const PING_INTERVAL = 1000;
const PING_TIMEOUT = 3000;
const PING_URL = "https://www.google.com/favicon.ico";
const SPEED_TEST_URL = "https://speed.cloudflare.com/__down?bytes=3000000";
const SPEED_SAMPLES = 3;
const HISTORY_KEY = "wifi-test-sessions";

const state = {
  isRunning: false,
  isPaused: false,
  pingData: [],
  sessions: loadSessions(),
  timerId: null,
  speedTest: {
    running: false,
    samples: [],
    result: null,
    progress: 0,
    error: null
  }
};

const ui = {
  tabs: Array.from(document.querySelectorAll(".tab")),
  pages: Array.from(document.querySelectorAll("[data-page]")),
  netInfo: document.getElementById("netInfo"),
  runStatus: document.getElementById("runStatus"),
  chartBars: document.getElementById("chartBars"),
  chartEmpty: document.getElementById("chartEmpty"),
  diagnosis: document.getElementById("diagnosis"),
  sessionName: document.getElementById("sessionName"),
  saveBtn: document.getElementById("saveBtn"),
  startBtn: document.getElementById("startBtn"),
  pauseBtn: document.getElementById("pauseBtn"),
  stopBtn: document.getElementById("stopBtn"),
  historyEmpty: document.getElementById("historyEmpty"),
  historyList: document.getElementById("historyList"),
  clearHistoryBtn: document.getElementById("clearHistoryBtn"),
  speedRing: document.getElementById("speedRing"),
  speedValue: document.getElementById("speedValue"),
  speedBtn: document.getElementById("speedBtn"),
  speedSummary: document.getElementById("speedSummary"),
  speedError: document.getElementById("speedError"),
  sampleRow: document.getElementById("sampleRow"),
  stats: {
    current: document.getElementById("statCurrent"),
    avg: document.getElementById("statAvg"),
    jitter: document.getElementById("statJitter"),
    min: document.getElementById("statMin"),
    p95: document.getElementById("statP95"),
    loss: document.getElementById("statLoss")
  }
};

bindEvents();
updateNetworkInfo();
renderAll();
setupNetworkListener();

function bindEvents() {
  ui.tabs.forEach((tab) => {
    tab.addEventListener("click", () => switchTab(tab.dataset.tab));
  });

  ui.startBtn.addEventListener("click", startMonitor);
  ui.pauseBtn.addEventListener("click", togglePause);
  ui.stopBtn.addEventListener("click", stopMonitor);
  ui.saveBtn.addEventListener("click", saveSession);
  ui.sessionName.addEventListener("keydown", (event) => {
    if (event.key === "Enter") saveSession();
  });

  ui.clearHistoryBtn.addEventListener("click", () => {
    state.sessions = [];
    persistSessions();
    renderHistory();
  });

  ui.speedBtn.addEventListener("click", runSpeedTest);
}

function switchTab(tabId) {
  ui.tabs.forEach((tab) => tab.classList.toggle("active", tab.dataset.tab === tabId));
  ui.pages.forEach((page) => page.classList.toggle("hidden", page.dataset.page !== tabId));
}

function startMonitor() {
  state.pingData = [];
  state.isRunning = true;
  state.isPaused = false;
  clearTimer();
  loopPing();
  renderMonitor();
}

function stopMonitor() {
  state.isRunning = false;
  state.isPaused = false;
  clearTimer();
  renderMonitor();
}

function togglePause() {
  state.isPaused = !state.isPaused;
  if (state.isPaused) {
    clearTimer();
  } else if (state.isRunning) {
    loopPing();
  }
  renderMonitor();
}

async function loopPing() {
  if (!state.isRunning || state.isPaused) return;

  const result = await measurePing();
  if (!state.isRunning || state.isPaused) return;

  state.pingData.push(result);
  if (state.pingData.length > MAX_HISTORY) {
    state.pingData = state.pingData.slice(-MAX_HISTORY);
  }

  renderMonitor();
  state.timerId = window.setTimeout(loopPing, PING_INTERVAL);
}

async function measurePing() {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), PING_TIMEOUT);
  const start = performance.now();

  try {
    await fetch(`${PING_URL}?_t=${Date.now()}`, {
      cache: "no-store",
      mode: "no-cors",
      signal: controller.signal
    });
    return { success: true, time: performance.now() - start };
  } catch {
    return { success: false, time: PING_TIMEOUT };
  } finally {
    window.clearTimeout(timeoutId);
  }
}

async function runSpeedTest() {
  if (state.speedTest.running) return;

  state.speedTest = {
    running: true,
    samples: [],
    result: null,
    progress: 0,
    error: null
  };
  renderSpeed();

  const samples = [];
  for (let i = 0; i < SPEED_SAMPLES; i += 1) {
    updateSpeedProgress(5 + (i / SPEED_SAMPLES) * 85, samples, null);
    try {
      const start = performance.now();
      const response = await fetch(`${SPEED_TEST_URL}&_t=${Date.now()}`, { cache: "no-store" });
      const blob = await response.blob();
      const seconds = (performance.now() - start) / 1000;
      const mbps = Number(((blob.size * 8) / seconds / (1024 * 1024)).toFixed(2));
      samples.push(mbps);
      updateSpeedProgress(5 + ((i + 1) / SPEED_SAMPLES) * 85, samples, null);
    } catch {
      state.speedTest = {
        running: false,
        samples,
        result: null,
        progress: 0,
        error: "測速失敗。這通常是瀏覽器封鎖跨來源下載、公司網路策略限制，或目前連線不穩定造成。"
      };
      renderSpeed();
      return;
    }
  }

  const average = Number((samples.reduce((sum, value) => sum + value, 0) / samples.length).toFixed(2));
  state.speedTest = {
    running: false,
    samples,
    result: average,
    progress: 100,
    error: null
  };
  renderSpeed();
}

function updateSpeedProgress(progress, samples, error) {
  state.speedTest = {
    running: true,
    samples: [...samples],
    result: null,
    progress,
    error
  };
  renderSpeed();
}

function saveSession() {
  const stats = calcStats(state.pingData);
  if (!stats || state.pingData.length < 5) return;

  const label = ui.sessionName.value.trim() || `測試 ${state.sessions.length + 1}`;
  state.sessions.unshift({
    id: Date.now(),
    name: label,
    stats,
    count: state.pingData.length,
    time: new Date().toLocaleTimeString("zh-TW", {
      hour: "2-digit",
      minute: "2-digit"
    })
  });

  ui.sessionName.value = "";
  persistSessions();
  renderHistory();
  renderMonitor();
}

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

  let jitterTotal = 0;
  for (let i = 1; i < valid.length; i += 1) {
    jitterTotal += Math.abs(valid[i] - valid[i - 1]);
  }

  return {
    current: last.success ? Math.round(last.time) : null,
    avg: Math.round(avg),
    jitter: Math.round(valid.length > 1 ? jitterTotal / (valid.length - 1) : 0),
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
      level: "bad",
      title: "封包遺失偏高",
      reason: `${stats.loss}% 的樣本失敗，連線可能有明顯中斷或干擾。`,
      tips: ["先靠近路由器再測一次。", "避免擁擠的 2.4GHz 頻段。", "檢查是否有人大量上傳或下載。"]
    };
  }

  if (stats.jitter > 80) {
    return {
      level: "bad",
      title: "延遲波動非常大",
      reason: `抖動約 ${stats.jitter}ms，影音通話與遊戲體感會很差。`,
      tips: ["優先改連 5GHz。", "檢查 AP 附近是否有遮蔽物或微波爐等干擾源。", "如果是多人共用網路，先排除背景下載。"]
    };
  }

  if (stats.loss > 2 || stats.p95 > stats.avg * 2.5 || stats.avg > 120 || stats.jitter > 30) {
    return {
      level: "warn",
      title: "網路品質有波動",
      reason: `平均 ${stats.avg}ms、P95 ${stats.p95}ms、抖動 ${stats.jitter}ms，已開始影響穩定性。`,
      tips: ["改在離 AP 更近的位置測試。", "若第一跳就高延遲，問題多半在 WiFi 或本地網路。", "可再用 PingPlotter 或 WinMTR 確認是內網還是 ISP。"]
    };
  }

  return {
    level: "good",
    title: "目前狀況穩定",
    reason: `平均 ${stats.avg}ms、抖動 ${stats.jitter}ms、遺失 ${stats.loss}%，整體表現正常。`,
    tips: ["若只在特定時段變差，可把該時段結果另外存檔比較。"]
  };
}

function renderAll() {
  renderMonitor();
  renderHistory();
  renderSpeed();
}

function renderMonitor() {
  const stats = calcStats(state.pingData);
  const diagnosis = diagnose(stats, state.pingData.length);

  renderStat(ui.stats.current, stats?.current, "ms", 100, 200);
  renderStat(ui.stats.avg, stats?.avg, "ms", 100, 200);
  renderStat(ui.stats.jitter, stats?.jitter, "ms", 30, 80);
  renderStat(ui.stats.min, stats?.min, "ms", 50, 100);
  renderStat(ui.stats.p95, stats?.p95, "ms", 150, 300);
  renderStat(ui.stats.loss, stats?.loss, "%", 2, 10);

  renderChart(state.pingData);

  if (diagnosis) {
    ui.diagnosis.className = `banner ${diagnosis.level}`;
    ui.diagnosis.innerHTML = `
      <h3>${diagnosis.title}</h3>
      <div>${diagnosis.reason}</div>
      <ul>${diagnosis.tips.map((tip) => `<li>${tip}</li>`).join("")}</ul>
    `;
    ui.diagnosis.classList.remove("hidden");
  } else {
    ui.diagnosis.classList.add("hidden");
    ui.diagnosis.innerHTML = "";
  }

  const canSave = Boolean(stats && state.pingData.length >= 5);
  ui.saveBtn.disabled = !canSave;

  ui.startBtn.classList.toggle("hidden", state.isRunning);
  ui.pauseBtn.classList.toggle("hidden", !state.isRunning);
  ui.stopBtn.classList.toggle("hidden", !state.isRunning);
  ui.pauseBtn.textContent = state.isPaused ? "繼續" : "暫停";

  const showRunningStatus = state.isRunning;
  ui.runStatus.classList.toggle("hidden", !showRunningStatus);
  ui.runStatus.lastElementChild.textContent = state.isPaused ? "已暫停" : "監測中";
}

function renderStat(element, value, unit, warnAt, badAt) {
  if (value === null || value === undefined) {
    element.innerHTML = `-<small>${unit}</small>`;
    element.className = "stat-value muted";
    return;
  }

  const tone = value > badAt ? "bad" : value > warnAt ? "warn" : "good";
  element.innerHTML = `${value}<small>${unit}</small>`;
  element.className = `stat-value ${tone}`;
}

function renderChart(data) {
  ui.chartBars.querySelectorAll(".bar").forEach((bar) => bar.remove());

  if (!data.length) {
    ui.chartEmpty.classList.remove("hidden");
    return;
  }

  ui.chartEmpty.classList.add("hidden");
  const fragment = document.createDocumentFragment();

  data.forEach((point) => {
    const height = point.success ? Math.min((point.time / 300) * 100, 100) : 100;
    const tone = !point.success ? "bad" : point.time > 200 ? "bad" : point.time > 100 ? "warn" : "good";
    const bar = document.createElement("div");
    bar.className = `bar ${tone}`;
    bar.style.height = `${Math.max(height, 2)}%`;
    bar.title = point.success ? `${Math.round(point.time)} ms` : "Timeout";
    fragment.appendChild(bar);
  });

  ui.chartBars.appendChild(fragment);
}

function renderHistory() {
  ui.historyList.innerHTML = "";

  if (!state.sessions.length) {
    ui.historyEmpty.classList.remove("hidden");
    ui.clearHistoryBtn.classList.add("hidden");
    return;
  }

  ui.historyEmpty.classList.add("hidden");
  ui.clearHistoryBtn.classList.remove("hidden");

  const maxAvg = Math.max(...state.sessions.map((session) => session.stats.avg), 1);
  const fragment = document.createDocumentFragment();

  state.sessions.forEach((session) => {
    const article = document.createElement("article");
    article.className = "card";
    const tone = session.stats.avg > 150 ? "bad" : session.stats.avg > 80 ? "warn" : "good";
    const width = Math.max((session.stats.avg / maxAvg) * 100, 10);
    article.innerHTML = `
      <div style="display:flex;justify-content:space-between;gap:12px;align-items:center">
        <div>
          <div style="font-weight:800">${session.name}</div>
          <div style="font-size:13px;color:var(--muted)">${session.time} ・ ${session.count} 筆樣本</div>
        </div>
        <button class="neutral" data-delete-session="${session.id}">刪除</button>
      </div>
      <div class="session-bar">
        <div class="session-fill ${tone}" style="width:${width}%">${session.stats.avg} ms</div>
      </div>
      <div class="session-meta">
        <span>抖動 ${session.stats.jitter}ms</span>
        <span>P95 ${session.stats.p95}ms</span>
        <span>遺失 ${session.stats.loss}%</span>
        <span>最低 ${session.stats.min}ms</span>
        <span>最高 ${session.stats.max}ms</span>
      </div>
    `;
    fragment.appendChild(article);
  });

  ui.historyList.appendChild(fragment);

  ui.historyList.querySelectorAll("[data-delete-session]").forEach((button) => {
    button.addEventListener("click", () => {
      const id = Number(button.dataset.deleteSession);
      state.sessions = state.sessions.filter((session) => session.id !== id);
      persistSessions();
      renderHistory();
    });
  });
}

function renderSpeed() {
  const { running, samples, result, progress, error } = state.speedTest;
  ui.speedRing.style.setProperty("--speed-progress", `${progress}%`);
  ui.speedValue.textContent = result ?? (running ? "..." : "--");
  ui.speedBtn.disabled = running;
  ui.speedBtn.textContent = running ? `測速中 (${samples.length}/${SPEED_SAMPLES})` : "開始測速";

  ui.sampleRow.innerHTML = samples
    .map((sample, index) => `<div>樣本 ${index + 1}<br><strong style="color:var(--text)">${sample} Mbps</strong></div>`)
    .join("");

  if (error) {
    ui.speedError.textContent = error;
    ui.speedError.classList.remove("hidden");
  } else {
    ui.speedError.classList.add("hidden");
    ui.speedError.textContent = "";
  }

  const summary = describeSpeed(result);
  if (summary && !running) {
    ui.speedSummary.className = `banner ${summary.level}`;
    ui.speedSummary.innerHTML = `<h3>${summary.title}</h3><div>${summary.text}</div>`;
    ui.speedSummary.classList.remove("hidden");
  } else {
    ui.speedSummary.classList.add("hidden");
    ui.speedSummary.innerHTML = "";
  }
}

function describeSpeed(mbps) {
  if (mbps === null || mbps === undefined) return null;
  if (mbps < 5) {
    return {
      level: "bad",
      title: "速度偏低",
      text: `${mbps} Mbps 只夠基本瀏覽與低畫質影音，遇到多人共用通常會明顯卡頓。`
    };
  }

  if (mbps < 25) {
    return {
      level: "warn",
      title: "中等速度",
      text: `${mbps} Mbps 足以日常使用與 HD 串流，但大型下載、多人共用或 4K 會開始吃力。`
    };
  }

  return {
    level: "good",
    title: "速度表現不錯",
    text: `${mbps} Mbps 已足夠大多數家庭場景。若體感仍差，問題更可能是延遲、抖動或 WiFi 穩定性。`
  };
}

function updateNetworkInfo() {
  const connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  if (!connection) {
    ui.netInfo.textContent = "Network API 資訊不可用";
    return;
  }

  const effectiveType = (connection.effectiveType || "unknown").toUpperCase();
  const downlink = connection.downlink ? `約 ${connection.downlink} Mbps` : "未知";
  const rtt = connection.rtt ? `${connection.rtt}ms` : "未知";
  ui.netInfo.textContent = `連線型態 ${effectiveType} ・ 估計 ${downlink} ・ RTT ${rtt}`;
}

function setupNetworkListener() {
  const connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  if (!connection || typeof connection.addEventListener !== "function") return;
  connection.addEventListener("change", updateNetworkInfo);
}

function clearTimer() {
  if (state.timerId !== null) {
    window.clearTimeout(state.timerId);
    state.timerId = null;
  }
}

function persistSessions() {
  localStorage.setItem(HISTORY_KEY, JSON.stringify(state.sessions));
}

function loadSessions() {
  try {
    return JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
  } catch {
    return [];
  }
}
