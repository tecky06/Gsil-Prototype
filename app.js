const api = {
  async request(path, options = {}) {
    const response = await fetch(path, {
      headers: { "Content-Type": "application/json", ...(options.headers || {}) },
      ...options
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "Request failed");
    return payload;
  },
  getState() {
    return this.request("/api/state");
  },
  runPull() {
    return this.request("/api/scheduler/run-pull", { method: "POST", body: "{}" });
  },
  updateVendor(id, patch) {
    return this.request(`/api/vendors/${id}`, { method: "PATCH", body: JSON.stringify(patch) });
  },
  approveSignal(id, body) {
    return this.request(`/api/signals/${id}/approve`, { method: "POST", body: JSON.stringify(body) });
  },
  rejectSignal(id, reason) {
    return this.request(`/api/signals/${id}/reject`, { method: "POST", body: JSON.stringify({ reason }) });
  },
  bulkSignals(action) {
    return this.request("/api/signals/bulk", { method: "POST", body: JSON.stringify({ action }) });
  },
  addSource(source) {
    return this.request("/api/sources", { method: "POST", body: JSON.stringify(source) });
  },
  updateSource(id, patch) {
    return this.request(`/api/sources/${id}`, { method: "PATCH", body: JSON.stringify(patch) });
  },
  addInternalInput(input) {
    return this.request("/api/internal-inputs", { method: "POST", body: JSON.stringify(input) });
  },
  qbr(vendorId) {
    return this.request("/api/qbr", { method: "POST", body: JSON.stringify({ vendorId }) });
  }
};

const prismLabels = {
  P: "Performance",
  R: "Risk",
  I: "Integration",
  S: "Score & Value",
  M: "Market Fit"
};

let state = {
  activeFilter: "all",
  vendors: [],
  sources: [],
  signals: [],
  internalInputs: [],
  audit: [],
  meta: {}
};

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => Array.from(document.querySelectorAll(selector));

function vendorById(id) {
  return state.vendors.find((vendor) => vendor.id === id);
}

function scoreVendor(vendor) {
  return Number(vendor.score || 0);
}

function toast(message) {
  const toastEl = $("#toast");
  toastEl.textContent = message;
  toastEl.classList.add("show");
  window.clearTimeout(toastEl._timer);
  toastEl._timer = window.setTimeout(() => toastEl.classList.remove("show"), 2800);
}

function setBusy(isBusy) {
  document.body.classList.toggle("busy", isBusy);
}

async function refresh(nextState) {
  if (nextState) {
    state = { ...state, ...nextState };
  } else {
    const payload = await api.getState();
    state = { ...state, ...payload };
  }
  renderSelects();
  renderAll();
}

async function action(label, fn) {
  try {
    setBusy(true);
    const result = await fn();
    if (result?.state) await refresh(result.state);
    return result;
  } catch (error) {
    toast(error.message || "Something went wrong");
    throw error;
  } finally {
    setBusy(false);
    if (label) toast(label);
  }
}

function renderMetrics() {
  const pending = state.signals.length;
  const red = state.vendors.filter((vendor) => vendor.status === "red").length;
  const activeSources = state.sources.filter((source) => source.active).length;
  const avgScore = state.vendors.length
    ? state.vendors.reduce((sum, vendor) => sum + scoreVendor(vendor), 0) / state.vendors.length
    : 0;
  $("#metricGrid").innerHTML = [
    ["Portfolio PRISM", avgScore.toFixed(1), "Weighted across all vendors"],
    ["Pending Gate", pending, "Signals awaiting human action"],
    ["Red Vendors", red, "Need procurement action"],
    ["Active Sources", activeSources, "Client-approved monitors"]
  ].map(([label, value, note]) => `<article class="metric"><span>${label}</span><strong>${value}</strong><small>${note}</small></article>`).join("");
}

function renderPortfolio() {
  const counts = {
    green: state.vendors.filter((vendor) => vendor.status === "green").length,
    amber: state.vendors.filter((vendor) => vendor.status === "amber").length,
    red: state.vendors.filter((vendor) => vendor.status === "red").length
  };
  const total = Math.max(1, state.vendors.length);
  $("#portfolioBars").innerHTML = Object.entries(counts).map(([key, count]) => {
    const width = Math.max(6, (count / total) * 100);
    return `
      <div class="portfolio-row">
        <strong>${key[0].toUpperCase() + key.slice(1)}</strong>
        <span class="bar-track"><span class="bar-fill" style="width:${width}%;background:var(--${key})"></span></span>
        <span>${count}</span>
      </div>
    `;
  }).join("");
  const lastRun = state.meta?.lastSchedulerRun ? new Date(state.meta.lastSchedulerRun).toLocaleString() : "Live";
  $("#portfolioUpdated").textContent = lastRun;
}

function renderRisks() {
  const risks = state.signals
    .filter((signal) => signal.sentiment === "Negative")
    .sort((a, b) => b.impact - a.impact)
    .slice(0, 3);
  $("#riskList").innerHTML = risks.map((signal) => `
    <article class="risk-item">
      <strong>${vendorById(signal.vendorId)?.name || "Vendor"}: ${signal.title}</strong>
      <p>${signal.summary}</p>
    </article>
  `).join("") || `<article class="risk-item"><strong>No active risk signals</strong><p>The current pending queue has no negative high-impact signals.</p></article>`;
}

function renderVendorCards() {
  const query = $("#globalSearch").value.trim().toLowerCase();
  const vendors = state.vendors.filter((vendor) => {
    const matchesFilter = state.activeFilter === "all" || vendor.status === state.activeFilter;
    const matchesQuery = !query || `${vendor.name} ${vendor.category} ${vendor.tier}`.toLowerCase().includes(query);
    return matchesFilter && matchesQuery;
  });
  $("#vendorGrid").innerHTML = vendors.map((vendor) => {
    const score = scoreVendor(vendor);
    const degrees = Math.round((score / 10) * 360);
    const dimensions = Object.entries(vendor.dimensions).map(([key, value]) => `
      <div class="dimension" title="${prismLabels[key]}">
        <span>${key}</span>
        <strong>${Number(value).toFixed(1)}</strong>
      </div>
    `).join("");
    return `
      <article class="vendor-card">
        <div class="card-top">
          <div>
            <h4>${vendor.specialist ? "★ " : ""}${vendor.name}</h4>
            <span class="muted">${vendor.category}</span>
          </div>
          <span class="badge ${vendor.status}">${vendor.status.toUpperCase()}</span>
        </div>
        <div class="score-row">
          <div>
            <p class="muted">${vendor.tier}</p>
            ${vendor.specialist ? '<span class="badge specialist">Specialist Partner</span>' : ""}
          </div>
          <div class="donut" style="background:conic-gradient(var(--green) 0deg ${degrees}deg,#e7ecef ${degrees}deg 360deg)"><span>${score.toFixed(1)}</span></div>
        </div>
        <div class="dimension-list">${dimensions}</div>
        <div class="vendor-meta">
          <span>Last pull: ${vendor.lastPull}</span>
          <span>Next: ${vendor.nextPull}</span>
        </div>
      </article>
    `;
  }).join("") || `<article class="risk-item"><strong>No matches</strong><p>Try a different search or status filter.</p></article>`;
}

function renderVendorTable() {
  $("#vendorTable").innerHTML = state.vendors.map((vendor) => `
    <article class="table-row">
      <div>
        <strong>${vendor.name}</strong>
        <div class="muted">${vendor.category}</div>
      </div>
      <span class="badge ${vendor.status}">${vendor.status.toUpperCase()}</span>
      <select data-schedule="${vendor.id}" aria-label="${vendor.name} schedule">
        ${["Daily", "Weekly", "Manual"].map((option) => `<option ${option === vendor.schedule ? "selected" : ""}>${option}</option>`).join("")}
      </select>
      <label class="toggle">
        <input type="checkbox" data-specialist="${vendor.id}" ${vendor.specialist ? "checked" : ""}>
        Specialist
      </label>
      <strong>${scoreVendor(vendor).toFixed(1)}</strong>
    </article>
  `).join("");
  $$("[data-schedule]").forEach((select) => {
    select.addEventListener("change", () => {
      action("Schedule updated", () => api.updateVendor(select.dataset.schedule, { schedule: select.value }));
    });
  });
  $$("[data-specialist]").forEach((checkbox) => {
    checkbox.addEventListener("change", () => {
      action("Specialist override updated", () => api.updateVendor(checkbox.dataset.specialist, { specialist: checkbox.checked }));
    });
  });
}

function renderSelects() {
  const vendorOptions = state.vendors.map((vendor) => `<option value="${vendor.id}">${vendor.name}</option>`).join("");
  const currentSignalVendor = $("#signalVendorFilter").value || "all";
  const currentInternalVendor = $("#internalVendor").value;
  const currentHistoryVendor = $("#historyVendor").value;
  $("#signalVendorFilter").innerHTML = `<option value="all">All vendors</option>${vendorOptions}`;
  $("#internalVendor").innerHTML = vendorOptions;
  $("#historyVendor").innerHTML = vendorOptions;
  if ([...$("#signalVendorFilter").options].some((option) => option.value === currentSignalVendor)) $("#signalVendorFilter").value = currentSignalVendor;
  if ([...$("#internalVendor").options].some((option) => option.value === currentInternalVendor)) $("#internalVendor").value = currentInternalVendor;
  if ([...$("#historyVendor").options].some((option) => option.value === currentHistoryVendor)) $("#historyVendor").value = currentHistoryVendor;
}

function renderSignals() {
  const type = $("#signalTypeFilter").value;
  const sentiment = $("#signalSentimentFilter").value;
  const vendorFilter = $("#signalVendorFilter").value;
  const query = $("#globalSearch").value.trim().toLowerCase();
  const signals = state.signals.filter((signal) => {
    const vendor = vendorById(signal.vendorId);
    const matchesQuery = !query || `${signal.title} ${signal.source} ${signal.summary} ${vendor?.name || ""}`.toLowerCase().includes(query);
    return (type === "all" || signal.type === type) && (sentiment === "all" || signal.sentiment === sentiment) && (vendorFilter === "all" || signal.vendorId === vendorFilter) && matchesQuery;
  });
  $("#signalList").innerHTML = signals.map((signal) => {
    const vendor = vendorById(signal.vendorId);
    const confClass = signal.confidence >= 70 ? "green" : signal.confidence >= 45 ? "amber" : "red";
    return `
      <article class="signal-card" data-signal-card="${signal.id}">
        <div class="signal-top">
          <div>
            <h4>${signal.title}</h4>
            <span class="muted">${vendor?.name || "Vendor"} · ${signal.source} · ${signal.type} · ${signal.sentiment}</span>
          </div>
          <span class="badge ${confClass}">${signal.confidence}%</span>
        </div>
        <p contenteditable="true" data-summary="${signal.id}">${signal.summary}</p>
        <div class="signal-controls">
          <label>
            Impact: <strong data-impact-value="${signal.id}">${signal.impact}/10</strong>
            <input type="range" min="1" max="10" value="${signal.impact}" data-impact="${signal.id}">
          </label>
          <label>
            Dimension
            <select data-dimension="${signal.id}">
              ${Object.keys(prismLabels).map((key) => `<option value="${key}" ${key === signal.dimension ? "selected" : ""}>${key} - ${prismLabels[key]}</option>`).join("")}
            </select>
          </label>
          <div class="signal-actions">
            <button class="primary-btn" data-approve="${signal.id}" type="button">Approve</button>
            <button class="secondary-btn" data-edit-approve="${signal.id}" type="button">Edit & approve</button>
            <button class="secondary-btn" data-reject="${signal.id}" type="button">Reject</button>
          </div>
        </div>
      </article>
    `;
  }).join("") || `<article class="risk-item"><strong>No pending signals</strong><p>The human gate is clear for the selected filters.</p></article>`;
  bindSignalEvents();
}

function signalPayload(signalId) {
  const card = document.querySelector(`[data-signal-card="${signalId}"]`);
  const signal = state.signals.find((item) => item.id === Number(signalId));
  return {
    summary: card?.querySelector("[data-summary]")?.textContent.trim() || signal?.summary,
    dimension: card?.querySelector("[data-dimension]")?.value || signal?.dimension,
    impact: Number(card?.querySelector("[data-impact]")?.value || signal?.impact)
  };
}

function bindSignalEvents() {
  $$("[data-impact]").forEach((input) => {
    input.addEventListener("input", () => {
      const value = $(`[data-impact-value="${input.dataset.impact}"]`);
      if (value) value.textContent = `${input.value}/10`;
    });
  });
  $$("[data-approve]").forEach((button) => {
    button.addEventListener("click", () => {
      action("Signal approved and PRISM recalculated", () => api.approveSignal(button.dataset.approve, signalPayload(button.dataset.approve)));
    });
  });
  $$("[data-edit-approve]").forEach((button) => {
    button.addEventListener("click", () => {
      action("Edited signal approved", () => api.approveSignal(button.dataset.editApprove, signalPayload(button.dataset.editApprove)));
    });
  });
  $$("[data-reject]").forEach((button) => {
    button.addEventListener("click", () => {
      const reason = "Reviewer rejected signal during gate review.";
      action("Signal rejected", () => api.rejectSignal(button.dataset.reject, reason));
    });
  });
}

function renderSources() {
  $("#sourceList").innerHTML = state.sources.map((source) => `
    <article class="source-card">
      <div>
        <h4>${source.name}</h4>
        <span class="muted">${source.url}</span>
      </div>
      <span>${source.category}</span>
      <span class="badge ${source.confidence === "High" ? "green" : source.confidence === "Medium" ? "amber" : "red"}">${source.confidence}</span>
      <button class="switch-btn ${source.active ? "on" : ""}" data-source-toggle="${source.id}" type="button">${source.active ? "ON" : "OFF"}</button>
    </article>
  `).join("");
  $$("[data-source-toggle]").forEach((button) => {
    button.addEventListener("click", () => {
      const source = state.sources.find((item) => item.id === Number(button.dataset.sourceToggle));
      action("Source library updated", () => api.updateSource(source.id, { active: !source.active }));
    });
  });
}

function renderInternalFeed() {
  $("#internalFeed").innerHTML = state.internalInputs.map((input) => `
    <article class="audit-item">
      <strong>${vendorById(input.vendorId)?.name || "Vendor"} · ${prismLabels[input.dimension]} · ${input.period}</strong>
      <p>${input.evidence} Internal weighting: ${input.weight}%.</p>
    </article>
  `).join("");
}

function renderAudit() {
  $("#auditCount").textContent = `${state.audit.length} events`;
  $("#auditList").innerHTML = state.audit.map((entry) => `
    <article class="audit-item">
      <strong>${entry.message}</strong>
      <p>${entry.actor || "GSIL"} · ${entry.createdAt ? new Date(entry.createdAt).toLocaleString() : "Logged"}</p>
    </article>
  `).join("");
}

function renderHistoryChart() {
  const vendor = vendorById($("#historyVendor").value) || state.vendors[0];
  if (!vendor) return;
  const values = vendor.history.slice(-8);
  const width = 720;
  const height = 260;
  const pad = 34;
  const step = (width - pad * 2) / Math.max(1, values.length - 1);
  const point = (value, index) => {
    const x = pad + index * step;
    const y = height - pad - ((value - 5) / 5) * (height - pad * 2);
    return [x, Math.max(pad, Math.min(height - pad, y))];
  };
  const points = values.map(point);
  const path = points.map(([x, y], index) => `${index === 0 ? "M" : "L"} ${x} ${y}`).join(" ");
  $("#historyChart").innerHTML = `
    <line class="chart-grid" x1="${pad}" y1="${pad}" x2="${pad}" y2="${height - pad}"></line>
    <line class="chart-grid" x1="${pad}" y1="${height - pad}" x2="${width - pad}" y2="${height - pad}"></line>
    <path class="chart-line" d="${path}"></path>
    ${points.map(([x, y], index) => `<circle class="chart-dot" cx="${x}" cy="${y}" r="6"><title>${Number(values[index]).toFixed(1)}</title></circle>`).join("")}
    <text x="${pad}" y="24" fill="#64717d">${vendor.name} PRISM trend</text>
    <text x="${width - 100}" y="${height - 14}" fill="#64717d">Now ${Number(values[values.length - 1]).toFixed(1)}</text>
  `;
}

function renderAll() {
  renderMetrics();
  renderPortfolio();
  renderRisks();
  renderVendorCards();
  renderVendorTable();
  renderSignals();
  renderSources();
  renderInternalFeed();
  renderAudit();
  renderHistoryChart();
  $("#notificationCount").textContent = state.signals.length;
}

function bindNavigation() {
  $$(".nav-item").forEach((button) => {
    button.addEventListener("click", () => {
      $$(".nav-item").forEach((item) => item.classList.remove("active"));
      $$(".view").forEach((view) => view.classList.remove("active"));
      button.classList.add("active");
      $(`#${button.dataset.view}`).classList.add("active");
    });
  });
}

function bindGlobalEvents() {
  $("#globalSearch").addEventListener("input", () => {
    renderVendorCards();
    renderSignals();
  });
  $$(".segmented button").forEach((button) => {
    button.addEventListener("click", () => {
      $$(".segmented button").forEach((item) => item.classList.remove("active"));
      button.classList.add("active");
      state.activeFilter = button.dataset.filter;
      renderVendorCards();
    });
  });
  ["#signalTypeFilter", "#signalSentimentFilter", "#signalVendorFilter"].forEach((selector) => {
    $(selector).addEventListener("change", renderSignals);
  });
  $("#historyVendor").addEventListener("change", renderHistoryChart);
  $("#internalWeight").addEventListener("input", () => {
    const value = Number($("#internalWeight").value);
    $("#internalWeightValue").textContent = `${value}% internal / ${100 - value}% external`;
  });
  $("#runPullBtn").addEventListener("click", async () => {
    const result = await action("", () => api.runPull());
    toast(`Auto-pull generated ${result.generated.length} new signals`);
  });
  $("#bulkApproveBtn").addEventListener("click", () => {
    action("High confidence signals approved", () => api.bulkSignals("approve-high"));
  });
  $("#bulkRejectBtn").addEventListener("click", () => {
    action("Low confidence signals rejected", () => api.bulkSignals("reject-low"));
  });
  $("#sourceForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const source = {
      name: $("#sourceName").value.trim(),
      url: $("#sourceUrl").value.trim(),
      category: $("#sourceCategory").value,
      confidence: $("#sourceConfidence").value
    };
    action("New source added", () => api.addSource(source)).then(() => event.target.reset());
  });
  $("#internalForm").addEventListener("submit", (event) => {
    event.preventDefault();
    const input = {
      vendorId: $("#internalVendor").value,
      dimension: $("#internalDimension").value,
      weight: Number($("#internalWeight").value),
      period: $("#internalPeriod").value,
      evidence: $("#internalEvidence").value.trim()
    };
    action("Internal input saved and score recalculated", () => api.addInternalInput(input)).then(() => {
      $("#internalEvidence").value = "";
    });
  });
  $("#qbrBtn").addEventListener("click", async () => {
    const vendorId = $("#historyVendor").value || state.vendors[0]?.id;
    const result = await action("", () => api.qbr(vendorId));
    toast(`QBR snapshot ready for ${result.snapshot.vendor} at ${result.snapshot.score.toFixed(1)}`);
  });
  $("#notifyBtn").addEventListener("click", () => toast(`${state.signals.length} signals need review before they affect PRISM`));
}

bindNavigation();
bindGlobalEvents();
refresh().catch((error) => {
  toast(`Could not load GSIL: ${error.message}`);
});
