(() => {
  const STORAGE_KEY = "campus_impact_dashboard_pw";
  const WIDTHS_KEY = "campus_impact_column_widths";
  const PREFS_KEY = "campus_impact_prefs";
  const HIDDEN_PREFIXES = ["_", "formhub/", "meta/"];
  const ALWAYS_SHOW = new Set(["_submission_time", "_submitted_by"]);
  const GOAL = 3000;
  const CHART_PALETTE = [
    "#c8921a", "#5c85f5", "#2ecc71", "#ab7cf5", "#e67e22",
    "#e74c3c", "#1abc9c", "#9b59b6", "#f39c12", "#34495e",
    "#16a085", "#d35400", "#c0392b", "#8e44ad", "#2980b9",
  ];
  const MAX_SLICES = 12;

  // ─── DOM REFS ──────────────────────────────────────────────────
  const $ = (id) => document.getElementById(id);
  const els = {
    loginScreen: $("loginScreen"),
    loginForm: $("loginForm"),
    passwordInput: $("passwordInput"),
    loginError: $("loginError"),
    appShell: $("appShell"),
    sidebar: $("sidebar"),
    sidebarOverlay: $("sidebarOverlay"),
    menuToggle: $("menuToggle"),
    topbarTitle: $("topbarTitle"),
    refreshBtn: $("refreshBtn"),
    logoutBtn: $("logoutBtn"),
    loadingState: $("loadingState"),
    errorState: $("errorState"),
    errorText: $("errorText"),
    retryBtn: $("retryBtn"),
    // pages
    pageDashboard: $("pageDashboard"),
    pageSubmissions: $("pageSubmissions"),
    pageReports: $("pageReports"),
    // dashboard
    statTotal: $("statTotal"),
    statProgressBar: $("statProgressBar"),
    statProgressLabel: $("statProgressLabel"),
    statRecent: $("statRecent"),
    statUnique: $("statUnique"),
    statUniqueLabel: $("statUniqueLabel"),
    uniqueFieldPicker: $("uniqueFieldPicker"),
    statRemaining: $("statRemaining"),
    ringFieldPicker: $("ringFieldPicker"),
    ringChart: $("ringChart"),
    ringCenterNum: $("ringCenterNum"),
    categoryList: $("categoryList"),
    timeBucketPicker: $("timeBucketPicker"),
    growthChart: $("growthChart"),
    barFieldPicker: $("barFieldPicker"),
    barChart: $("barChart"),
    recentSubmissionsList: $("recentSubmissionsList"),
    fieldSummaryList: $("fieldSummaryList"),
    dashDownloadPdf: $("dashDownloadPdf"),
    navDownloadPdf: $("navDownloadPdf"),
    // submissions
    searchInput: $("searchInput"),
    columnFilter: $("columnFilter"),
    dateField: $("dateField"),
    dateFrom: $("dateFrom"),
    dateTo: $("dateTo"),
    clearDatesBtn: $("clearDatesBtn"),
    tableHead: $("tableHead"),
    tableBody: $("tableBody"),
    emptyState: $("emptyState"),
    subsStatTotal: $("subsStatTotal"),
    subsStatShowing: $("subsStatShowing"),
    subsStatCols: $("subsStatCols"),
    subsStatRefresh: $("subsStatRefresh"),
    exportCsvBtn: $("exportCsvBtn"),
    exportPdfBtn: $("exportPdfBtn"),
    // reports
    reportDateFrom: $("reportDateFrom"),
    reportDateTo: $("reportDateTo"),
    reportPdfBtn: $("reportPdfBtn"),
    reportCsvBtn: $("reportCsvBtn"),
    reportTotal: $("reportTotal"),
    reportInRange: $("reportInRange"),
    reportFields: $("reportFields"),
    reportEarliest: $("reportEarliest"),
  };

  // ─── STATE ─────────────────────────────────────────────────────
  const state = {
    password: sessionStorage.getItem(STORAGE_KEY) || "",
    rows: [],
    columns: [],
    categoricalColumns: [],
    dateColumns: [],
    sortBy: null,
    sortDir: 1,
    columnWidths: loadJson(WIDTHS_KEY, {}),
    prefs: loadJson(PREFS_KEY, {}),
    lastRefresh: null,
    charts: { ring: null, growth: null, bar: null },
  };

  function loadJson(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) || fallback; }
    catch { return fallback; }
  }
  function saveJson(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
  }
  function savePrefs() { saveJson(PREFS_KEY, state.prefs); }

  // ─── FETCH ─────────────────────────────────────────────────────
  async function fetchSubmissions() {
    const hadPassword = !!state.password;
    els.errorState.hidden = true;
    els.loadingState.hidden = false;
    try {
      const headers = { Accept: "application/json" };
      if (state.password) headers["X-Dashboard-Password"] = state.password;
      const res = await fetch("/api/submissions", { headers });
      if (res.status === 401) {
        state.password = "";
        sessionStorage.removeItem(STORAGE_KEY);
        showLogin(hadPassword ? "Incorrect password." : "");
        return;
      }
      if (!res.ok) {
        const body = await res.json().catch(() => ({ error: res.statusText }));
        throw new Error(body.error || `HTTP ${res.status}`);
      }
      const data = await res.json();
      state.rows = Array.isArray(data.results) ? data.results : [];
      state.lastRefresh = new Date();
      buildColumns();
      ensureDefaults();
      populatePickers();
      els.loadingState.hidden = true;
      showAppShell();
      renderRoute();
    } catch (err) {
      els.loadingState.hidden = true;
      showAppShell();
      els.errorText.textContent = err.message || String(err);
      els.errorState.hidden = false;
    }
  }

  function showLogin(message) {
    els.appShell.hidden = true;
    els.loginScreen.hidden = false;
    if (message) {
      els.loginError.textContent = message;
      els.loginError.hidden = false;
    } else {
      els.loginError.hidden = true;
    }
  }
  function showAppShell() {
    els.loginScreen.hidden = true;
    els.appShell.hidden = false;
  }

  // ─── COLUMN ANALYSIS ───────────────────────────────────────────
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
    state.categoricalColumns = detectCategoricalColumns();
  }

  function detectDateColumns() {
    const candidates = new Set();
    for (const c of state.columns) {
      if (/time|date|_at$|start|end/i.test(c)) candidates.add(c);
    }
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

  function detectCategoricalColumns() {
    const result = [];
    for (const c of state.columns) {
      if (state.dateColumns.includes(c)) continue;
      const uniq = new Set();
      let total = 0;
      for (const row of state.rows) {
        const v = row[c];
        if (v == null || v === "") continue;
        total++;
        uniq.add(typeof v === "object" ? JSON.stringify(v) : String(v));
        if (uniq.size > 100) break;
      }
      // Heuristic: finite distinct set of values, not every-value-unique
      if (total > 0 && uniq.size <= Math.max(50, total * 0.9)) result.push(c);
    }
    return result;
  }

  function ensureDefaults() {
    const p = state.prefs;
    if (!p.dateField || !state.dateColumns.includes(p.dateField)) {
      p.dateField = state.dateColumns.includes("_submission_time")
        ? "_submission_time"
        : (state.dateColumns[0] || "");
    }
    const firstCat = state.categoricalColumns[0] || state.columns[0] || "";
    const secondCat = state.categoricalColumns[1] || firstCat;
    if (!p.ringField || !state.columns.includes(p.ringField)) p.ringField = firstCat;
    if (!p.barField || !state.columns.includes(p.barField)) p.barField = secondCat;
    if (!p.uniqueField || !state.columns.includes(p.uniqueField)) p.uniqueField = firstCat;
    if (!p.timeBucket) p.timeBucket = "month";
    savePrefs();
  }

  function populatePickers() {
    const columnOpts = (sel, cols, value) => {
      sel.innerHTML = cols.map(c => `<option value="${attr(c)}">${esc(c)}</option>`).join("");
      if (value && cols.includes(value)) sel.value = value;
    };
    const emptyFirstOpts = (sel, label, cols, value) => {
      sel.innerHTML = `<option value="">${label}</option>` +
        cols.map(c => `<option value="${attr(c)}">${esc(c)}</option>`).join("");
      if (value && cols.includes(value)) sel.value = value;
    };

    emptyFirstOpts(els.columnFilter, "All columns", state.columns, "");
    emptyFirstOpts(els.dateField, "(no date filter)", state.dateColumns, state.prefs.dateField);
    columnOpts(els.uniqueFieldPicker, state.columns, state.prefs.uniqueField);
    columnOpts(els.ringFieldPicker, state.columns, state.prefs.ringField);
    columnOpts(els.barFieldPicker, state.columns, state.prefs.barField);
    els.timeBucketPicker.value = state.prefs.timeBucket || "month";

    // Report dates mirror submissions' range if set
    if (state.prefs.dateFrom) { els.dateFrom.value = state.prefs.dateFrom; els.reportDateFrom.value = state.prefs.dateFrom; }
    if (state.prefs.dateTo) { els.dateTo.value = state.prefs.dateTo; els.reportDateTo.value = state.prefs.dateTo; }
  }

  // ─── ROUTER ────────────────────────────────────────────────────
  function currentRoute() {
    const hash = location.hash || "#/dashboard";
    const m = hash.match(/^#\/(dashboard|submissions|reports)/);
    return m ? m[1] : "dashboard";
  }
  function renderRoute() {
    const route = currentRoute();
    els.pageDashboard.hidden = route !== "dashboard";
    els.pageSubmissions.hidden = route !== "submissions";
    els.pageReports.hidden = route !== "reports";
    els.topbarTitle.textContent = { dashboard: "Dashboard", submissions: "Submissions", reports: "Reports" }[route];
    document.querySelectorAll(".nav-item[data-route]").forEach(a => {
      a.classList.toggle("active", a.dataset.route === route);
    });
    closeSidebar();
    if (route === "dashboard") renderDashboard();
    else if (route === "submissions") renderSubmissions();
    else if (route === "reports") renderReports();
  }
  function closeSidebar() {
    els.sidebar.classList.remove("open");
    els.sidebarOverlay.classList.remove("active");
  }

  // ─── DASHBOARD RENDER ──────────────────────────────────────────
  function renderDashboard() {
    const total = state.rows.length;
    const progress = Math.min(Math.round((total / GOAL) * 1000) / 10, 100);

    animateNumber(els.statTotal, total);
    animateNumber(els.statRemaining, Math.max(GOAL - total, 0));
    requestAnimationFrame(() => {
      els.statProgressBar.style.width = progress + "%";
      els.statProgressLabel.textContent = `${progress}% achieved`;
    });

    // Recent (last 30 days) — based on selected date field if available
    const dateCol = state.prefs.dateField || (state.dateColumns.includes("_submission_time") ? "_submission_time" : state.dateColumns[0]);
    let recent = 0;
    if (dateCol) {
      const cutoff = Date.now() - 30 * 86400000;
      for (const row of state.rows) {
        const ts = Date.parse(row[dateCol]);
        if (!isNaN(ts) && ts >= cutoff) recent++;
      }
    }
    animateNumber(els.statRecent, recent);

    // Unique values of the chosen field
    const uniqField = state.prefs.uniqueField;
    const uniqSet = new Set();
    if (uniqField) {
      for (const row of state.rows) {
        const v = row[uniqField];
        if (v != null && v !== "") uniqSet.add(typeof v === "object" ? JSON.stringify(v) : String(v));
      }
    }
    animateNumber(els.statUnique, uniqSet.size);
    els.statUniqueLabel.textContent = uniqField ? `Unique ${uniqField}` : "Unique values";

    renderRingChart();
    renderGrowthChart();
    renderBarChart();
    renderRecentSubmissions();
    renderFieldSummary();
  }

  function groupCounts(col) {
    const counts = {};
    for (const row of state.rows) {
      const raw = row[col];
      const key = raw == null || raw === "" ? "(empty)" : typeof raw === "object" ? JSON.stringify(raw) : String(raw);
      counts[key] = (counts[key] || 0) + 1;
    }
    return Object.entries(counts).sort((a, b) => b[1] - a[1]);
  }

  function renderRingChart() {
    if (state.charts.ring) { state.charts.ring.destroy(); state.charts.ring = null; }
    const col = state.prefs.ringField;
    if (!col) { els.categoryList.innerHTML = '<div class="empty-hint">Pick a column to see the breakdown.</div>'; return; }
    const entries = groupCounts(col);
    const top = entries.slice(0, MAX_SLICES);
    const otherCount = entries.slice(MAX_SLICES).reduce((s, [, n]) => s + n, 0);
    if (otherCount > 0) top.push(["(other)", otherCount]);

    const total = top.reduce((s, [, n]) => s + n, 0);
    const colors = top.map((_, i) => CHART_PALETTE[i % CHART_PALETTE.length]);

    state.charts.ring = new Chart(els.ringChart, {
      type: "doughnut",
      data: {
        labels: top.map(e => e[0]),
        datasets: [{ data: top.map(e => e[1]), backgroundColor: colors, borderWidth: 2, borderColor: "#fff", hoverOffset: 6 }],
      },
      options: {
        cutout: "68%",
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => ` ${ctx.label}: ${ctx.raw}` } } },
        animation: { animateRotate: true, duration: 900 },
      },
    });

    els.ringCenterNum.textContent = total.toLocaleString();

    els.categoryList.innerHTML = top.map(([label, count], i) => {
      const pct = total ? Math.round((count / total) * 100) : 0;
      const color = colors[i];
      return `
        <div class="cat-row">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
            <div style="display:flex;align-items:center;gap:8px;min-width:0">
              <span style="width:10px;height:10px;border-radius:50%;background:${color};display:inline-block;flex-shrink:0"></span>
              <span style="font-size:12.5px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(label)}</span>
            </div>
            <span style="font-size:12px;color:var(--muted);flex-shrink:0;margin-left:8px">${count} · ${pct}%</span>
          </div>
          <div class="ci-progress"><div class="ci-progress-bar" style="background:${color};width:${pct}%"></div></div>
        </div>`;
    }).join("");
  }

  function renderGrowthChart() {
    if (state.charts.growth) { state.charts.growth.destroy(); state.charts.growth = null; }
    const dateCol = state.prefs.dateField || (state.dateColumns.includes("_submission_time") ? "_submission_time" : state.dateColumns[0]);
    if (!dateCol) return;
    const bucket = state.prefs.timeBucket || "month";
    const counts = new Map();
    for (const row of state.rows) {
      const ts = Date.parse(row[dateCol]);
      if (isNaN(ts)) continue;
      const k = bucketKey(new Date(ts), bucket);
      counts.set(k, (counts.get(k) || 0) + 1);
    }
    const sorted = Array.from(counts.entries()).sort((a, b) => a[0].localeCompare(b[0]));
    const ctx = els.growthChart.getContext("2d");
    const grad = ctx.createLinearGradient(0, 0, 0, 200);
    grad.addColorStop(0, "rgba(200,146,26,0.30)");
    grad.addColorStop(1, "rgba(200,146,26,0.00)");

    state.charts.growth = new Chart(ctx, {
      type: "line",
      data: {
        labels: sorted.map(e => e[0]),
        datasets: [{
          label: "Submissions",
          data: sorted.map(e => e[1]),
          borderColor: "#c8921a",
          backgroundColor: grad,
          borderWidth: 2.5,
          tension: 0.4,
          fill: true,
          pointBackgroundColor: "#c8921a",
          pointBorderColor: "#fff",
          pointBorderWidth: 2,
          pointRadius: 4,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: { color: "rgba(0,0,0,0.04)" } },
          y: { grid: { color: "rgba(0,0,0,0.04)" }, beginAtZero: true, ticks: { precision: 0 } },
        },
        animation: { duration: 900 },
      },
    });
  }

  function renderBarChart() {
    if (state.charts.bar) { state.charts.bar.destroy(); state.charts.bar = null; }
    const col = state.prefs.barField;
    if (!col) return;
    const entries = groupCounts(col);
    const top = entries.slice(0, MAX_SLICES);
    const otherCount = entries.slice(MAX_SLICES).reduce((s, [, n]) => s + n, 0);
    if (otherCount > 0) top.push(["(other)", otherCount]);
    const colors = top.map((_, i) => CHART_PALETTE[i % CHART_PALETTE.length]);

    state.charts.bar = new Chart(els.barChart, {
      type: "bar",
      data: {
        labels: top.map(e => e[0]),
        datasets: [{
          label: col,
          data: top.map(e => e[1]),
          backgroundColor: colors.map(c => c + "dd"),
          borderRadius: 6,
          borderSkipped: false,
        }],
      },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: { color: "rgba(0,0,0,0.04)" }, beginAtZero: true, ticks: { precision: 0 } },
          y: { grid: { display: false } },
        },
        animation: { duration: 900 },
      },
    });
  }

  function renderRecentSubmissions() {
    const dateCol = state.prefs.dateField || "_submission_time";
    const labelCol = pickLabelColumn();
    const subCol = pickSubColumn(labelCol);
    const sorted = [...state.rows].sort((a, b) => {
      const ta = Date.parse(a[dateCol]) || 0;
      const tb = Date.parse(b[dateCol]) || 0;
      return tb - ta;
    });
    const top = sorted.slice(0, 5);
    if (top.length === 0) {
      els.recentSubmissionsList.innerHTML = '<div class="empty-hint"><i class="bi bi-inbox" style="font-size:28px;display:block;margin-bottom:8px"></i>No submissions yet.</div>';
      return;
    }
    els.recentSubmissionsList.innerHTML = top.map(row => {
      const name = String(row[labelCol] || "—");
      const sub = subCol ? String(row[subCol] || "") : "";
      const when = dateCol ? formatDate(row[dateCol]) : "";
      const initials = name.split(/\s+/).map(s => s[0]).filter(Boolean).slice(0, 2).join("").toUpperCase() || "?";
      return `
        <div class="student-card">
          <div class="student-avatar">${esc(initials)}</div>
          <div style="flex:1;min-width:0">
            <div style="font-size:13px;font-weight:600;color:var(--text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(name)}</div>
            <div style="font-size:11px;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(sub)} ${when ? " · " + esc(when) : ""}</div>
          </div>
        </div>`;
    }).join("");
  }

  function pickLabelColumn() {
    const preferred = ["name", "full_name", "student_name", "first_name", "title"];
    for (const p of preferred) {
      const match = state.columns.find(c => c.toLowerCase().includes(p));
      if (match) return match;
    }
    return state.columns.find(c => !state.dateColumns.includes(c)) || state.columns[0];
  }
  function pickSubColumn(skip) {
    const preferred = ["university", "school", "campus", "course", "email", "phone"];
    for (const p of preferred) {
      const match = state.columns.find(c => c !== skip && c.toLowerCase().includes(p));
      if (match) return match;
    }
    return state.columns.find(c => c !== skip && !state.dateColumns.includes(c)) || null;
  }

  function renderFieldSummary() {
    if (state.columns.length === 0) {
      els.fieldSummaryList.innerHTML = '<div class="empty-hint">No fields detected.</div>';
      return;
    }
    const items = state.columns.slice(0, 10).map(c => {
      let filled = 0;
      for (const row of state.rows) {
        const v = row[c];
        if (v != null && v !== "") filled++;
      }
      const pct = state.rows.length ? Math.round((filled / state.rows.length) * 100) : 0;
      const kind = state.dateColumns.includes(c) ? "date" : state.categoricalColumns.includes(c) ? "category" : "field";
      return `
        <div class="cat-row" style="padding:8px 4px">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;gap:8px">
            <span style="font-size:12.5px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(c)}</span>
            <span class="badge-ci badge-type" style="font-size:9px;padding:1px 7px">${kind}</span>
          </div>
          <div class="ci-progress"><div class="ci-progress-bar" style="background:#5c85f5;width:${pct}%"></div></div>
          <div style="font-size:10px;color:var(--muted);margin-top:2px">${filled}/${state.rows.length} filled · ${pct}%</div>
        </div>`;
    }).join("");
    const more = state.columns.length > 10 ? `<div style="font-size:11px;color:var(--muted);padding:8px 4px 0;text-align:center">+ ${state.columns.length - 10} more fields</div>` : "";
    els.fieldSummaryList.innerHTML = items + more;
  }

  // ─── SUBMISSIONS RENDER ────────────────────────────────────────
  function renderSubmissions() {
    const rows = getFilteredRows();
    els.subsStatTotal.textContent = state.rows.length.toLocaleString();
    els.subsStatShowing.textContent = rows.length.toLocaleString();
    els.subsStatCols.textContent = state.columns.length;
    els.subsStatRefresh.textContent = state.lastRefresh ? state.lastRefresh.toLocaleString() : "—";

    els.tableHead.innerHTML = state.columns.map(c => {
      const arrow = state.sortBy === c ? (state.sortDir === 1 ? " ▲" : " ▼") : "";
      const w = state.columnWidths[c];
      const style = w ? ` style="width:${w}px;min-width:${w}px;max-width:${w}px;"` : "";
      return `<th data-col="${attr(c)}"${style}>${esc(c)}${arrow}<span class="col-resizer" data-col="${attr(c)}"></span></th>`;
    }).join("");

    if (rows.length === 0) {
      els.tableBody.innerHTML = "";
      els.emptyState.hidden = false;
      return;
    }
    els.emptyState.hidden = true;
    els.tableBody.innerHTML = rows.map(row => {
      return "<tr>" + state.columns.map(c => {
        const v = row[c];
        const txt = v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
        return `<td title="${attr(txt)}">${esc(txt)}</td>`;
      }).join("") + "</tr>";
    }).join("");
  }

  function getFilteredRows() {
    const q = (els.searchInput.value || "").trim().toLowerCase();
    const col = els.columnFilter.value;
    const dateCol = els.dateField.value;
    const fromTs = els.dateFrom.value ? Date.parse(els.dateFrom.value) : null;
    const toTs = els.dateTo.value ? Date.parse(els.dateTo.value) + 86400000 : null;

    let rows = state.rows.filter(row => {
      if (dateCol && (fromTs != null || toTs != null)) {
        const ts = Date.parse(row[dateCol]);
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

  // ─── REPORTS RENDER ────────────────────────────────────────────
  function renderReports() {
    els.reportTotal.textContent = state.rows.length.toLocaleString();
    els.reportFields.textContent = state.columns.length;

    const dateCol = state.prefs.dateField || "_submission_time";
    const fromTs = els.reportDateFrom.value ? Date.parse(els.reportDateFrom.value) : null;
    const toTs = els.reportDateTo.value ? Date.parse(els.reportDateTo.value) + 86400000 : null;

    let inRange = 0, earliest = null;
    for (const row of state.rows) {
      const ts = Date.parse(row[dateCol]);
      if (!isNaN(ts)) {
        if (earliest == null || ts < earliest) earliest = ts;
        if ((fromTs == null || ts >= fromTs) && (toTs == null || ts < toTs)) inRange++;
      }
    }
    if (fromTs == null && toTs == null) inRange = state.rows.length;
    els.reportInRange.textContent = inRange.toLocaleString();
    els.reportEarliest.textContent = earliest ? new Date(earliest).toLocaleDateString() : "—";
  }

  function reportFilteredRows() {
    const dateCol = state.prefs.dateField || "_submission_time";
    const fromTs = els.reportDateFrom.value ? Date.parse(els.reportDateFrom.value) : null;
    const toTs = els.reportDateTo.value ? Date.parse(els.reportDateTo.value) + 86400000 : null;
    if (fromTs == null && toTs == null) return state.rows;
    return state.rows.filter(row => {
      const ts = Date.parse(row[dateCol]);
      if (isNaN(ts)) return false;
      if (fromTs != null && ts < fromTs) return false;
      if (toTs != null && ts >= toTs) return false;
      return true;
    });
  }

  // ─── EXPORTS ───────────────────────────────────────────────────
  function exportCsv(rows) {
    const header = state.columns.join(",");
    const body = rows.map(row => state.columns.map(c => csvCell(row[c])).join(",")).join("\n");
    const blob = new Blob([header + "\n" + body], { type: "text/csv;charset=utf-8;" });
    downloadBlob(blob, `campus-impact-${timestamp()}.csv`);
  }
  function exportPdf(rows, subtitle) {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
    doc.setFontSize(16);
    doc.setTextColor(26, 31, 54);
    doc.text("Campus Impact — TAG SCT Changanyikeni", 40, 44);
    doc.setFontSize(10);
    doc.setTextColor(107, 114, 128);
    doc.text(`Exported ${new Date().toLocaleString()} · ${rows.length} rows${subtitle ? " · " + subtitle : ""}`, 40, 62);
    doc.autoTable({
      startY: 78,
      head: [state.columns],
      body: rows.map(row => state.columns.map(c => {
        const v = row[c];
        return v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
      })),
      styles: { fontSize: 7, cellPadding: 3, overflow: "linebreak" },
      headStyles: { fillColor: [176, 125, 14], textColor: 255 },
      alternateRowStyles: { fillColor: [245, 247, 252] },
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
  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // ─── UTILS ─────────────────────────────────────────────────────
  function timestamp() {
    const d = new Date();
    const p = n => String(n).padStart(2, "0");
    return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
  }
  function bucketKey(d, bucket) {
    const p = n => String(n).padStart(2, "0");
    if (bucket === "day") return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    if (bucket === "week") {
      const onejan = new Date(d.getFullYear(), 0, 1);
      const week = Math.ceil(((d - onejan) / 86400000 + onejan.getDay() + 1) / 7);
      return `${d.getFullYear()}-W${p(week)}`;
    }
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}`;
  }
  function formatDate(v) {
    const ts = Date.parse(v);
    if (isNaN(ts)) return "";
    const d = new Date(ts);
    return d.toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" });
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function attr(s) { return esc(s); }

  function animateNumber(el, target) {
    const dur = 900;
    const start = parseInt((el.textContent || "0").replace(/,/g, ""), 10) || 0;
    const diff = target - start;
    const t0 = performance.now();
    function tick(now) {
      const t = Math.min((now - t0) / dur, 1);
      const eased = t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;
      el.textContent = Math.round(start + diff * eased).toLocaleString();
      if (t < 1) requestAnimationFrame(tick);
      else el.textContent = target.toLocaleString();
    }
    requestAnimationFrame(tick);
  }

  // ─── COLUMN RESIZING ───────────────────────────────────────────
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

  // ─── WIRING ────────────────────────────────────────────────────
  els.loginForm.addEventListener("submit", (e) => {
    e.preventDefault();
    state.password = els.passwordInput.value;
    sessionStorage.setItem(STORAGE_KEY, state.password);
    fetchSubmissions();
  });
  els.refreshBtn.addEventListener("click", fetchSubmissions);
  els.retryBtn.addEventListener("click", fetchSubmissions);
  els.logoutBtn.addEventListener("click", () => {
    state.password = "";
    sessionStorage.removeItem(STORAGE_KEY);
    state.rows = []; state.columns = [];
    showLogin();
  });

  els.menuToggle.addEventListener("click", () => {
    els.sidebar.classList.toggle("open");
    els.sidebarOverlay.classList.toggle("active");
  });
  els.sidebarOverlay.addEventListener("click", closeSidebar);

  window.addEventListener("hashchange", renderRoute);

  // Dashboard pickers
  els.uniqueFieldPicker.addEventListener("change", () => { state.prefs.uniqueField = els.uniqueFieldPicker.value; savePrefs(); renderDashboard(); });
  els.ringFieldPicker.addEventListener("change", () => { state.prefs.ringField = els.ringFieldPicker.value; savePrefs(); renderRingChart(); });
  els.barFieldPicker.addEventListener("change", () => { state.prefs.barField = els.barFieldPicker.value; savePrefs(); renderBarChart(); });
  els.timeBucketPicker.addEventListener("change", () => { state.prefs.timeBucket = els.timeBucketPicker.value; savePrefs(); renderGrowthChart(); });

  // Submissions filters
  els.searchInput.addEventListener("input", renderSubmissions);
  els.columnFilter.addEventListener("change", renderSubmissions);
  els.dateField.addEventListener("change", () => { state.prefs.dateField = els.dateField.value; savePrefs(); renderSubmissions(); });
  els.dateFrom.addEventListener("change", () => { state.prefs.dateFrom = els.dateFrom.value; savePrefs(); renderSubmissions(); });
  els.dateTo.addEventListener("change", () => { state.prefs.dateTo = els.dateTo.value; savePrefs(); renderSubmissions(); });
  els.clearDatesBtn.addEventListener("click", () => {
    els.dateFrom.value = ""; els.dateTo.value = "";
    state.prefs.dateFrom = ""; state.prefs.dateTo = "";
    savePrefs(); renderSubmissions();
  });

  els.tableHead.addEventListener("click", (e) => {
    if (e.target.closest(".col-resizer")) return;
    const th = e.target.closest("th");
    if (!th) return;
    const col = th.dataset.col;
    if (state.sortBy === col) state.sortDir *= -1;
    else { state.sortBy = col; state.sortDir = 1; }
    renderSubmissions();
  });

  els.exportCsvBtn.addEventListener("click", () => exportCsv(getFilteredRows()));
  els.exportPdfBtn.addEventListener("click", () => {
    const sub = (els.dateFrom.value || els.dateTo.value) ? `${els.dateFrom.value || "…"} → ${els.dateTo.value || "…"}` : "";
    exportPdf(getFilteredRows(), sub);
  });
  els.dashDownloadPdf.addEventListener("click", () => exportPdf(state.rows, ""));
  els.navDownloadPdf.addEventListener("click", (e) => { e.preventDefault(); exportPdf(state.rows, ""); });

  // Reports
  els.reportDateFrom.addEventListener("change", renderReports);
  els.reportDateTo.addEventListener("change", renderReports);
  els.reportPdfBtn.addEventListener("click", () => {
    const rows = reportFilteredRows();
    const sub = (els.reportDateFrom.value || els.reportDateTo.value) ? `${els.reportDateFrom.value || "…"} → ${els.reportDateTo.value || "…"}` : "";
    exportPdf(rows, sub);
  });
  els.reportCsvBtn.addEventListener("click", () => exportCsv(reportFilteredRows()));

  // ─── BOOT ──────────────────────────────────────────────────────
  if (!location.hash) location.hash = "#/dashboard";
  if (state.password) showAppShell();
  else showLogin();
  fetchSubmissions();
})();