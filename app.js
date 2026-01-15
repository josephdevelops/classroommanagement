// app.js (ES module)
// Capstone-friendly design: data-driven scenarios + lightweight event bus + decision/outcome tracking.

const $ = (sel) => document.querySelector(sel);

const ui = {
  scenarioSelect: $("#scenarioSelect"),
  studentName: $("#studentName"),
  btnStart: $("#btnStart"),
  btnBack: $("#btnBack"),
  btnEnd: $("#btnEnd"),
  btnReset: $("#btnReset"),
  btnExport: $("#btnExport"),

  simEmpty: $("#simEmpty"),
  simLive: $("#simLive"),

  pillScenario: $("#pillScenario"),
  pillStep: $("#pillStep"),
  pillScore: $("#pillScore"),

  promptText: $("#promptText"),
  choices: $("#choices"),
  feedbackText: $("#feedbackText"),

  mDecisions: $("#mDecisions"),
  mRisk: $("#mRisk"),
  mOutcome: $("#mOutcome"),
  log: $("#log"),
  reflectionPrompt: $("#reflectionPrompt")
};

// --- Simple event bus (keeps architecture explainable) ---
class EventBus {
  #handlers = new Map();
  on(eventName, handler) {
    if (!this.#handlers.has(eventName)) this.#handlers.set(eventName, []);
    this.#handlers.get(eventName).push(handler);
  }
  emit(eventName, payload) {
    (this.#handlers.get(eventName) || []).forEach(h => h(payload));
  }
}
const bus = new EventBus();

// --- App state ---
const state = {
  catalog: null,
  scenario: null,
  currentStepId: null,
  score: 0,
  risk: 0,
  decisionLog: [],
  stepHistory: [] // stack of { stepId, score, risk }
};

function nowIso() {
  return new Date().toISOString();
}

function riskLabel(risk) {
  if (risk <= 0) return "Low";
  if (risk <= 2) return "Medium";
  return "High";
}

function selectOutcome(scenario, score) {
  // outcomes sorted by minScore descending
  const sorted = [...scenario.outcomes].sort((a, b) => b.minScore - a.minScore);
  return sorted.find(o => score >= o.minScore) || sorted[sorted.length - 1];
}

function randomItem(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function renderScenarioOptions(catalog) {
  ui.scenarioSelect.innerHTML = `<option value="">Select a scenario…</option>`;
  for (const s of catalog.scenarios) {
    const opt = document.createElement("option");
    opt.value = s.id;
    opt.textContent = `${s.title}`;
    ui.scenarioSelect.appendChild(opt);
  }
}

function getScenarioById(catalog, id) {
  return catalog.scenarios.find(s => s.id === id) || null;
}

function getStepById(scenario, id) {
  return scenario.steps.find(st => st.id === id) || null;
}

function setSimVisible(isVisible) {
  ui.simEmpty.classList.toggle("hidden", isVisible);
  ui.simLive.classList.toggle("hidden", !isVisible);
}

function clearLogUI() {
  ui.log.innerHTML = "";
}

function appendLogItem(item) {
  const div = document.createElement("div");
  div.className = "log-item";
  div.innerHTML = `
    <div><strong>${item.stepId}</strong> • ${new Date(item.timestamp).toLocaleString()}</div>
    <div class="muted">Decision: ${escapeHtml(item.choiceText)}</div>
    <div class="muted">Feedback: ${escapeHtml(item.feedback)}</div>
    <div class="muted">Δscore: ${item.scoreDelta >= 0 ? "+" : ""}${item.scoreDelta} • Δrisk: ${item.riskDelta >= 0 ? "+" : ""}${item.riskDelta}</div>
  `;
  ui.log.prepend(div);
}

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function updateDashboard() {
  ui.mDecisions.textContent = String(state.decisionLog.length);
  ui.mRisk.textContent = riskLabel(state.risk);

  if (!state.scenario) {
    ui.mOutcome.textContent = "—";
    ui.reflectionPrompt.textContent = "Complete a scenario to generate a reflection prompt.";
    return;
  }

  const outcome = selectOutcome(state.scenario, state.score);
  ui.mOutcome.textContent = outcome.label;
}

function updatePills(stepNumberDisplay) {
  ui.pillScenario.textContent = `Scenario: ${state.scenario ? state.scenario.title : "—"}`;
  ui.pillStep.textContent = `Step: ${stepNumberDisplay}`;
  ui.pillScore.textContent = `Score: ${state.score}`;
}

function renderStep(stepId) {
  const step = getStepById(state.scenario, stepId);
  if (!step) return;

  state.currentStepId = stepId;

  const stepIndex = state.scenario.steps.findIndex(s => s.id === stepId);
  updatePills(stepIndex >= 0 ? (stepIndex + 1) : "—");

  ui.promptText.textContent = step.prompt;

  ui.choices.innerHTML = "";
  for (const ch of step.choices) {
    const btn = document.createElement("button");
    btn.className = "choice";
    btn.type = "button";
    btn.textContent = ch.text;
    btn.addEventListener("click", () => bus.emit("choice:selected", { step, choice: ch }));
    ui.choices.appendChild(btn);
  }

  ui.btnBack.disabled = state.stepHistory.length === 0;
}

function endScenario() {
  if (!state.scenario) return;

  const outcome = selectOutcome(state.scenario, state.score);
  const reflection = randomItem(state.scenario.reflectionPrompts);

  ui.feedbackText.textContent =
    `Scenario ended. Outcome: ${outcome.label} — ${outcome.summary}`;

  ui.reflectionPrompt.textContent =
    `${reflection} (Score: ${state.score}, Risk: ${riskLabel(state.risk)})`;

  updateDashboard();

  // Disable choices at end
  ui.choices.innerHTML = "";
  ui.promptText.textContent = "Scenario complete. Review the decision log and reflection prompt.";
  ui.btnBack.disabled = true;
}

function hardReset() {
  state.scenario = null;
  state.currentStepId = null;
  state.score = 0;
  state.risk = 0;
  state.decisionLog = [];
  state.stepHistory = [];

  setSimVisible(false);
  clearLogUI();

  ui.feedbackText.textContent = "Make a decision to see immediate feedback.";
  ui.promptText.textContent = "—";

  updateDashboard();
  updatePills("—");

  ui.btnStart.disabled = !ui.scenarioSelect.value;
}

function exportLog() {
  const payload = {
    exportedAt: nowIso(),
    trainee: ui.studentName.value?.trim() || null,
    scenarioId: state.scenario?.id || ui.scenarioSelect.value || null,
    scenarioTitle: state.scenario?.title || null,
    score: state.score,
    risk: state.risk,
    decisions: state.decisionLog
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);

  const a = document.createElement("a");
  a.href = url;
  a.download = `capstone-decision-log-${Date.now()}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();

  URL.revokeObjectURL(url);
}

// --- Event handlers (event-driven system) ---
bus.on("choice:selected", ({ step, choice }) => {
  // Save history for "Back" support
  state.stepHistory.push({
    stepId: state.currentStepId,
    score: state.score,
    risk: state.risk
  });

  // Update state
  state.score += choice.scoreDelta;
  state.risk += choice.riskDelta;

  const entry = {
    timestamp: nowIso(),
    scenarioId: state.scenario.id,
    stepId: step.id,
    choiceId: choice.id,
    choiceText: choice.text,
    scoreDelta: choice.scoreDelta,
    riskDelta: choice.riskDelta,
    feedback: choice.feedback
  };
  state.decisionLog.push(entry);

  // Update UI feedback + log
  ui.feedbackText.textContent = choice.feedback;
  appendLogItem(entry);
  updateDashboard();

  // Navigate
  if (choice.nextStepId === "__END__") {
    endScenario();
  } else {
    renderStep(choice.nextStepId);
  }
});

ui.btnBack.addEventListener("click", () => {
  const prev = state.stepHistory.pop();
  if (!prev) return;

  // Rewind to previous snapshot
  state.currentStepId = prev.stepId;
  state.score = prev.score;
  state.risk = prev.risk;

  // Remove last decision log entry
  const removed = state.decisionLog.pop();
  // Re-render log (simple and reliable)
  clearLogUI();
  for (const item of state.decisionLog) appendLogItem(item);

  ui.feedbackText.textContent = removed
    ? "Reverted one step. Choose again."
    : "Choose a decision to see immediate feedback.";

  updateDashboard();
  renderStep(prev.stepId);
});

ui.btnEnd.addEventListener("click", () => endScenario());
ui.btnReset.addEventListener("click", () => hardReset());
ui.btnExport.addEventListener("click", () => exportLog());

ui.scenarioSelect.addEventListener("change", () => {
  ui.btnStart.disabled = !ui.scenarioSelect.value;
});

ui.btnStart.addEventListener("click", () => {
  const scenarioId = ui.scenarioSelect.value;
  const s = getScenarioById(state.catalog, scenarioId);
  if (!s) return;

  // Initialize scenario run
  state.scenario = s;
  state.currentStepId = s.startStepId;
  state.score = 0;
  state.risk = 0;
  state.decisionLog = [];
  state.stepHistory = [];

  clearLogUI();
  setSimVisible(true);

  ui.feedbackText.textContent = "Make a decision to see immediate feedback.";
  updateDashboard();

  renderStep(s.startStepId);
});

// --- Boot ---
async function main() {
  try {
    const res = await fetch("./scenarios.json", { cache: "no-store" });
    if (!res.ok) throw new Error(`Failed to load scenarios.json (${res.status})`);
    state.catalog = await res.json();

    renderScenarioOptions(state.catalog);
    ui.btnStart.disabled = !ui.scenarioSelect.value;
    updateDashboard();
    updatePills("—");
  } catch (err) {
    ui.scenarioSelect.innerHTML = `<option value="">Error loading scenarios</option>`;
    ui.btnStart.disabled = true;
    console.error(err);
    alert("Could not load scenarios.json. If you're opening the file directly, use a local server or proper hosting (see instructions).");
  }
}

main();
