(() => {
  const STORAGE_KEY = "campus_impact_dashboard_pw";
  const WIDTHS_KEY = "campus_impact_column_widths";
  const PREFS_KEY = "campus_impact_prefs";
  const HIDDEN_PREFIXES = ["_", "formhub/", "meta/"];
  const ALWAYS_SHOW = new Set(["_submission_time", "_submitted_by"]);
  const MAX_CHART_SLICES = 15;

  const els = {
    login: document.getElementById("loginSection"),
    loginForm: document.getElementById("loginForm"),
    passwordInput: document.getElementById("passwordInput"),
    loginError: document.getElementById("loginError"),
    dashboard: document.getElementById("dashboardSection"),
    loading: document.getElementById("loadingSection"),
    errorSection: document.getElementById("errorSection"),
    errorMessage: document.getElementById("errorMessage"),
    retryBtn: document.getElementById("retryBtn"),
    refreshBtn: document.getElementById("refreshBtn"),
    exportCsvBtn: document.getElementById("exportCsvBtn"),
    exportPdfBtn: document.getElementById("exportPdfBtn"),
    logoutBtn: document.getElementById("logoutBtn"),
    search: document.getElementById("searchInput"),
    columnFilter: document.getElementById("columnFilter"),
    dateField: document.getElementById("dateField"),
    dateFrom: document.getElementById("dateFrom"),
    dateTo: document.getElementById("dateTo"),
    clearDatesBtn: document.getElementById("clearDatesBtn"),
    chartGroupBy: document.getElementById("chartGroupBy"),
    timeBucket: document.getElementById("timeBucket"),
    countCanvas: document.getElementById("countChart"),
    timeCanvas: document.getElementById("timeChart"),
    tableHead: document.getElementById("tableHead"),
    tableBody: document.getElementById("tableBody"),
    statTotal: document.getElementById("statTotal"),
    statShowing: document.getElementById("statShowing"),
    statRefresh: document.getElementById("statRefresh"),
    emptyState: document.getElementById("emptyState"),
  };

  const state = {
    password: sessionStorage.getItem(STORAGE_KEY) || "",
    rows: [],
    columns: [],
    dateColumns: [],
    sortBy: null,
    sortDir: 1,
    columnWidths: loadJson(WIDTHS_KEY, {}),
    prefs: loadJson(PREFS_KEY, {}),
    countChart: null,
    timeChart: null,
  };

  function loadJson(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) || fallback; }
    catch { return fallback; }
  }
  function saveJson(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
  }

  function show(el) { el.hidden = false; }
  function hide(el) { el.hidden = true; }
  function hideAllSections() {
    hide(els.login); hide(els.dashboard); hide(els.loading); hide(els.errorSection);
  }

  async function fetchSubmissions() {
    hideAllSections();
    show(els.loading);
    try {
      const headers = { Accept: "application/json" };
      if (state.password) headers["X-Dashboard-Password"] = state.password;
      const res = await fetch("/api/submissions", { headers });
      if (res.status === 401) {
        state.password = "";
        sessionStorage.removeItem(STORAGE_KEY);
        hideAllSections();
        show(els.login);
        els.loginError.textContent = "Incorrect password.";
        show(els.loginError);
        return;
      }
      if (!res.ok) {
        const body = await res.json().catch(() => ({ error: res.statusText }));
        throw new Error(body.error || `HTTP ${res.status}`);
      }
      const data = await res.json();
      state.rows = Array.isArray(data.results) ? data.results : [];
      buildColumns();
      restorePrefs();
      renderAll();
      els.statTotal.textContent = state.rows.length.toLocaleString();
      els.statRefresh.textContent = new Date().toLocaleString();
      hideAllSections();
      show(els.dashboard);
      show(els.logoutBtn);
    } catch (err) {
      hideAllSections();
      els.errorMessage.textContent = err.message || String(err);
      show(els.errorSection);
    }
  }

  function buildColumns() {
    const seen = new Set();
    for (const row of state.rows) {
      for (const key of Object.keys(row)) {
        if (ALWAYS_SHOW.has(key)) { seen.add(key); continue; }
        if (HIDDEN_PREFIXES.some(p => key.startsWith(p))) continue;
        seen.add(key);
      }
    }
    state.columns = Array.from(seen);
    state.dateColumns = detectDateColumns();

    els.columnFilter.innerHTML = '<option value="">All columns</option>' +
      state.columns.map(c => `<option value="${escapeAttr(c)}">${escapeHtml(c)}</option>`).join("");

    els.dateField.innerHTML = '<option value="">(no date filter)</option>' +
      state.dateColumns.map(c => `<option value="${escapeAttr(c)}">${escapeHtml(c)}</option>`).join("");
    if (state.dateColumns.includes("_submission_time")) els.dateField.value = "_submission_time";

    els.chartGroupBy.innerHTML = '<option value="">(pick a column)</option>' +
      state.columns.map(c => `<option value="${escapeAttr(c)}">${escapeHtml(c)}</option>`).join("");
  }

  function detectDateColumns() {
    const candidates = new Set();
    for (const c of state.columns) {
      if (/time|date|_at$|start|end/i.test(c)) candidates.add(c);
    }
    // Sample a few rows to confirm parseability.
    const confirmed = [];
    for (const c of candidates) {
      let ok = 0, checked = 0;
      for (const row of state.rows) {
        const v = row[c];
        if (v == null || v === "") continue;
        checked++;
        if (!isNaN(Date.parse(v))) ok++;
        if (checked >= 10) break;
      }
      if (checked > 0 && ok / checked >= 0.7) confirmed.push(c);
    }
    return confirmed;
  }

  function restorePrefs() {
    const p = state.prefs;
    if (p.dateField && state.dateColumns.includes(p.dateField)) els.dateField.value = p.dateField;
    if (p.dateFrom) els.dateFrom.value = p.dateFrom;
    if (p.dateTo) els.dateTo.value = p.dateTo;
    if (p.chartGroupBy && state.columns.includes(p.chartGroupBy)) els.chartGroupBy.value = p.chartGroupBy;
    if (p.timeBucket) els.timeBucket.value = p.timeBucket;
  }

  function savePrefs() {
    state.prefs = {
      dateField: els.dateField.value,
      dateFrom: els.dateFrom.value,
      dateTo: els.dateTo.value,
      chartGroupBy: els.chartGroupBy.value,
      timeBucket: els.timeBucket.value,
    };
    saveJson(PREFS_KEY, state.prefs);
  }

  function getFilteredRows() {
    const q = els.search.value.trim().toLowerCase();
    const col = els.columnFilter.value;
    const dateCol = els.dateField.value;
    const fromTs = els.dateFrom.value ? Date.parse(els.dateFrom.value) : null;
    const toTs = els.dateTo.value ? Date.parse(els.dateTo.value) + 86400000 : null; // inclusive end-of-day

    let rows = state.rows.filter(row => {
      if (dateCol && (fromTs != null || toTs != null)) {
        const v = row[dateCol];
        const ts = v ? Date.parse(v) : NaN;
        if (isNaN(ts)) return false;
        if (fromTs != null && ts < fromTs) return false;
        if (toTs != null && ts >= toTs) return false;
      }
      if (q) {
        if (col) {
          const v = row[col];
          return v != null && String(v).toLowerCase().includes(q);
        }
        return state.columns.some(c => {
          const v = row[c];
          return v != null && String(v).toLowerCase().includes(q);
        });
      }
      return true;
    });

    if (state.sortBy) {
      const dir = state.sortDir;
      rows = [...rows].sort((a, b) => {
        const va = a[state.sortBy], vb = b[state.sortBy];
        if (va == null && vb == null) return 0;
        if (va == null) return 1;
        if (vb == null) return -1;
        if (va < vb) return -1 * dir;
        if (va > vb) return 1 * dir;
        return 0;
      });
    }
    return rows;
  }

  function renderAll() {
    renderTable();
    renderCharts();
  }

  function renderTable() {
    const rows = getFilteredRows();
    els.statShowing.textContent = rows.length.toLocaleString();

    els.tableHead.innerHTML = state.columns.map(c => {
      const arrow = state.sortBy === c ? (state.sortDir === 1 ? " ▲" : " ▼") : "";
      const w = state.columnWidths[c];
      const style = w ? ` style="width:${w}px;min-width:${w}px;max-width:${w}px;"` : "";
      return `<th data-col="${escapeAttr(c)}"${style}><span class="col-label">${escapeHtml(c)}${arrow}</span><span class="col-resizer" data-col="${escapeAttr(c)}"></span></th>`;
    }).join("");

    if (rows.length === 0) {
      els.tableBody.innerHTML = "";
      show(els.emptyState);
      return;
    }
    hide(els.emptyState);
    els.tableBody.innerHTML = rows.map(row => {
      return "<tr>" + state.columns.map(c => {
        const v = row[c];
        const txt = v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
        return `<td title="${escapeAttr(txt)}">${escapeHtml(txt)}</td>`;
      }).join("") + "</tr>";
    }).join("");
  }

  function renderCharts() {
    const rows = getFilteredRows();
    renderCountChart(rows);
    renderTimeChart(rows);
  }

  function renderCountChart(rows) {
    const groupCol = els.chartGroupBy.value;
    if (state.countChart) { state.countChart.destroy(); state.countChart = null; }
    if (!groupCol) return;
    const counts = {};
    for (const row of rows) {
      const raw = row[groupCol];
      const key = raw == null || raw === "" ? "(empty)" : typeof raw === "object" ? JSON.stringify(raw) : String(raw);
      counts[key] = (counts[key] || 0) + 1;
    }
    const entries = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    const top = entries.slice(0, MAX_CHART_SLICES);
    const otherCount = entries.slice(MAX_CHART_SLICES).reduce((s, [, n]) => s + n, 0);
    if (otherCount > 0) top.push(["(other)", otherCount]);
    state.countChart = new Chart(els.countCanvas, {
      type: "bar",
      data: {
        labels: top.map(e => e[0]),
        datasets: [{ label: `Count by ${groupCol}`, data: top.map(e => e[1]), backgroundColor: "#2563eb" }],
      },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
      },
    });
  }

  function renderTimeChart(rows) {
    const dateCol = els.dateField.value || (state.dateColumns.includes("_submission_time") ? "_submission_time" : state.dateColumns[0]);
    if (state.timeChart) { state.timeChart.destroy(); state.timeChart = null; }
    if (!dateCol) return;
    const bucket = els.timeBucket.value || "month";
    const counts = new Map();
    for (const row of rows) {
      const v = row[dateCol];
      const ts = v ? Date.parse(v) : NaN;
      if (isNaN(ts)) continue;
      const key = bucketKey(new Date(ts), bucket);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    const sorted = Array.from(counts.entries()).sort((a, b) => a[0].localeCompare(b[0]));
    state.timeChart = new Chart(els.timeCanvas, {
      type: "line",
      data: {
        labels: sorted.map(e => e[0]),
        datasets: [{
          label: `Submissions (${bucket})`,
          data: sorted.map(e => e[1]),
          borderColor: "#1e3a8a",
          backgroundColor: "rgba(30,58,138,0.15)",
          tension: 0.25,
          fill: true,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: { y: { beginAtZero: true, ticks: { precision: 0 } } },
      },
    });
  }

  function bucketKey(d, bucket) {
    const pad = n => String(n).padStart(2, "0");
    if (bucket === "day") return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    if (bucket === "week") {
      const onejan = new Date(d.getFullYear(), 0, 1);
      const week = Math.ceil(((d - onejan) / 86400000 + onejan.getDay() + 1) / 7);
      return `${d.getFullYear()}-W${pad(week)}`;
    }
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  }

  function exportCsv() {
    const rows = getFilteredRows();
    const header = state.columns.join(",");
    const body = rows.map(row => state.columns.map(c => csvCell(row[c])).join(",")).join("\n");
    const blob = new Blob([header + "\n" + body], { type: "text/csv;charset=utf-8;" });
    downloadBlob(blob, `campus-impact-${timestamp()}.csv`);
  }

  function exportPdf() {
    const rows = getFilteredRows();
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
    doc.setFontSize(14);
    doc.text("Campus Impact Submissions", 40, 40);
    doc.setFontSize(9);
    const dateLine = (els.dateFrom.value || els.dateTo.value)
      ? ` — ${els.dateFrom.value || "…"} to ${els.dateTo.value || "…"}`
      : "";
    doc.text(`Exported ${new Date().toLocaleString()} — ${rows.length} rows${dateLine}`, 40, 58);
    doc.autoTable({
      startY: 72,
      head: [state.columns],
      body: rows.map(row => state.columns.map(c => {
        const v = row[c];
        return v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
      })),
      styles: { fontSize: 7, cellPadding: 3, overflow: "linebreak" },
      headStyles: { fillColor: [30, 58, 138], textColor: 255 },
      margin: { left: 20, right: 20 },
    });
    doc.save(`campus-impact-${timestamp()}.pdf`);
  }

  function csvCell(v) {
    if (v == null) return "";
    const s = typeof v === "object" ? JSON.stringify(v) : String(v);
    if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  }
  function timestamp() {
    const d = new Date();
    const pad = n => String(n).padStart(2, "0");
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
  }
  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function escapeAttr(s) { return escapeHtml(s); }

  // ─── Column resizing ─────────────────────────────────────────────────────
  let resizing = null;
  els.tableHead.addEventListener("mousedown", (e) => {
    const handle = e.target.closest(".col-resizer");
    if (!handle) return;
    e.preventDefault();
    const th = handle.closest("th");
    resizing = {
      col: handle.dataset.col,
      startX: e.clientX,
      startWidth: th.getBoundingClientRect().width,
      th,
    };
    document.body.style.cursor = "col-resize";
  });
  document.addEventListener("mousemove", (e) => {
    if (!resizing) return;
    const w = Math.max(60, Math.round(resizing.startWidth + (e.clientX - resizing.startX)));
    resizing.th.style.width = w + "px";
    resizing.th.style.minWidth = w + "px";
    resizing.th.style.maxWidth = w + "px";
    state.columnWidths[resizing.col] = w;
  });
  document.addEventListener("mouseup", () => {
    if (!resizing) return;
    saveJson(WIDTHS_KEY, state.columnWidths);
    resizing = null;
    document.body.style.cursor = "";
  });

  // ─── Wiring ──────────────────────────────────────────────────────────────
  els.loginForm.addEventListener("submit", (e) => {
    e.preventDefault();
    state.password = els.passwordInput.value;
    sessionStorage.setItem(STORAGE_KEY, state.password);
    hide(els.loginError);
    fetchSubmissions();
  });

  els.refreshBtn.addEventListener("click", fetchSubmissions);
  els.retryBtn.addEventListener("click", fetchSubmissions);
  els.exportCsvBtn.addEventListener("click", exportCsv);
  els.exportPdfBtn.addEventListener("click", exportPdf);
  els.logoutBtn.addEventListener("click", () => {
    state.password = "";
    sessionStorage.removeItem(STORAGE_KEY);
    state.rows = []; state.columns = [];
    hideAllSections();
    show(els.login);
    hide(els.logoutBtn);
  });

  els.search.addEventListener("input", renderAll);
  els.columnFilter.addEventListener("change", renderAll);
  els.dateField.addEventListener("change", () => { savePrefs(); renderAll(); });
  els.dateFrom.addEventListener("change", () => { savePrefs(); renderAll(); });
  els.dateTo.addEventListener("change", () => { savePrefs(); renderAll(); });
  els.clearDatesBtn.addEventListener("click", () => {
    els.dateFrom.value = ""; els.dateTo.value = "";
    savePrefs(); renderAll();
  });
  els.chartGroupBy.addEventListener("change", () => { savePrefs(); renderCharts(); });
  els.timeBucket.addEventListener("change", () => { savePrefs(); renderCharts(); });

  els.tableHead.addEventListener("click", (e) => {
    if (e.target.closest(".col-resizer")) return;
    const th = e.target.closest("th");
    if (!th) return;
    const col = th.dataset.col;
    if (state.sortBy === col) state.sortDir *= -1;
    else { state.sortBy = col; state.sortDir = 1; }
    renderTable();
  });

  fetchSubmissions();
})();