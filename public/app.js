const form = document.querySelector("#setup-form");
const submitButton = document.querySelector("#submit-button");
const statusCard = document.querySelector("#status-card");
const statusText = document.querySelector("#status-text");
const personasEl = document.querySelector("#personas");
const transcriptEl = document.querySelector("#transcript");
const insightsEl = document.querySelector("#insights");
const materialsEl = document.querySelector("#materials");
const sessionTitleEl = document.querySelector("#session-title");
const researchLensEl = document.querySelector("#research-lens");
const healthPillEl = document.querySelector("#health-pill");
const reportLinkEl = document.querySelector("#report-link");
const personaCountEl = document.querySelector("#persona-count");
const transcriptCountEl = document.querySelector("#transcript-count");
const personaTemplate = document.querySelector("#persona-template");
const turnTemplate = document.querySelector("#turn-template");

let pollTimer = null;

async function checkHealth() {
  try {
    const response = await fetch("/api/health");
    const data = await response.json();
    healthPillEl.textContent = data.hasKey
      ? `Gemini ready: ${data.model}`
      : "Gemini key missing";
    if (data.model && document.querySelector("#model")) {
      document.querySelector("#model").value = data.model;
    }
  } catch (_error) {
    healthPillEl.textContent = "Health check unavailable";
  }
}

function setStatus(text, visible = true) {
  statusText.textContent = text;
  statusCard.classList.toggle("hidden", !visible);
}

function setReportLink(session) {
  if (session?.status === "completed" && session?.id) {
    reportLinkEl.href = `/api/sessions/${session.id}/report.pdf`;
    reportLinkEl.classList.remove("disabled");
    reportLinkEl.setAttribute("aria-disabled", "false");
    return;
  }

  reportLinkEl.href = "#";
  reportLinkEl.classList.add("disabled");
  reportLinkEl.setAttribute("aria-disabled", "true");
}

function chip(label, className = "") {
  const span = document.createElement("span");
  span.className = `chip ${className}`.trim();
  span.textContent = label;
  return span;
}

function renderPersonas(personas) {
  personaCountEl.textContent = `${personas.length} participant${personas.length === 1 ? "" : "s"}`;

  if (!personas.length) {
    personasEl.className = "personas empty-state";
    personasEl.textContent = "Persona cards will appear here once the session starts.";
    return;
  }

  personasEl.className = "personas";
  personasEl.replaceChildren();

  for (const persona of personas) {
    const node = personaTemplate.content.cloneNode(true);
    node.querySelector(".persona-name").textContent = persona.name;
    node.querySelector(".persona-headline").textContent = persona.headline;
    node.querySelector(".persona-demographic").textContent = persona.demographicSnapshot;
    node.querySelector(".persona-personality").textContent = persona.personality;

    const motivationsEl = node.querySelector(".motivations");
    motivationsEl.append(chip("Motivations", "label"));
    for (const item of persona.motivations || []) {
      motivationsEl.append(chip(item));
    }

    const objectionsEl = node.querySelector(".objections");
    objectionsEl.append(chip("Objections", "label"));
    for (const item of persona.objections || []) {
      objectionsEl.append(chip(item));
    }

    personasEl.append(node);
  }
}

function renderTranscript(transcript) {
  transcriptCountEl.textContent = `${transcript.length} turn${transcript.length === 1 ? "" : "s"}`;

  if (!transcript.length) {
    transcriptEl.className = "transcript empty-state";
    transcriptEl.textContent = "The simulated discussion will appear here once Gemini finishes the session.";
    return;
  }

  transcriptEl.className = "transcript";
  transcriptEl.replaceChildren();

  for (const turn of transcript) {
    const node = turnTemplate.content.cloneNode(true);
    node.querySelector(".turn-speaker").textContent = turn.speakerName;
    node.querySelector(".turn-round").textContent = `Round ${turn.round + 1}`;
    node.querySelector(".turn-sentiment").textContent = turn.sentiment;
    node.querySelector(".turn-message").textContent = turn.message;

    const signalsEl = node.querySelector(".signals");
    for (const signal of turn.signals || []) {
      signalsEl.append(chip(signal));
    }

    transcriptEl.append(node);
  }

  transcriptEl.scrollTop = transcriptEl.scrollHeight;
}

function renderInsights(insights) {
  if (!insights) {
    insightsEl.className = "insights empty-state";
    insightsEl.textContent = "Final themes, barriers, and product recommendations will appear here.";
    return;
  }

  insightsEl.className = "insights";
  insightsEl.replaceChildren();

  const summary = document.createElement("section");
  summary.className = "insight-section";
  summary.innerHTML = `
    <h4 class="insight-title">Executive summary</h4>
    <p class="insights-summary">${insights.summary}</p>
  `;
  insightsEl.append(summary);

  const grid = document.createElement("div");
  grid.className = "insights-grid";

  const sections = [
    ["Top themes", insights.topThemes || []],
    ["Strongest appeals", insights.strongestAppeals || []],
    ["Largest barriers", insights.largestBarriers || []],
    ["Message advice", insights.messageAdvice || []],
    ["Product moves", insights.productMoves || []]
  ];

  for (const [title, items] of sections) {
    const section = document.createElement("section");
    section.className = "insight-section";
    const list = items.map((item) => `<li>${item}</li>`).join("");
    section.innerHTML = `
      <h4 class="insight-title">${title}</h4>
      <ul class="insight-list">${list}</ul>
    `;
    grid.append(section);
  }

  insightsEl.append(grid);

  if (insights.segmentNotes?.length) {
    const segmentSection = document.createElement("section");
    segmentSection.className = "insight-section";
    const notes = insights.segmentNotes
      .map(
        (note) =>
          `<p class="segment-note"><strong>${note.personaName}:</strong> ${note.takeaway}</p>`
      )
      .join("");
    segmentSection.innerHTML = `
      <h4 class="insight-title">Segment notes</h4>
      ${notes}
    `;
    insightsEl.append(segmentSection);
  }
}

function renderMaterials(materials) {
  if (
    !materials ||
    (!materials.websiteUrls?.length &&
      !materials.imageUrls?.length &&
      !materials.uploadedImages?.length &&
      !materials.retrievedSources?.length)
  ) {
    materialsEl.className = "materials empty-state";
    materialsEl.textContent =
      "Public websites, image URLs, and local uploads will be listed here after the run.";
    return;
  }

  materialsEl.className = "materials";
  materialsEl.replaceChildren();

  const sections = [
    ["Website URLs", materials.websiteUrls || []],
    ["Image URLs", materials.imageUrls || []],
    ["Local uploads", materials.uploadedImages || []],
    [
      "Retrieved sources",
      (materials.retrievedSources || []).map((item) => {
        const label = item.title ? `${item.title} (${item.status})` : item.status;
        const sourceUrl = item.url || item.retrievedUrl || "";
        return sourceUrl ? `${label}: ${sourceUrl}` : label;
      })
    ]
  ];

  for (const [title, items] of sections) {
    if (!items.length) {
      continue;
    }

    const section = document.createElement("section");
    section.className = "insight-section";
    const list = items.map((item) => `<li>${item}</li>`).join("");
    section.innerHTML = `
      <h4 class="insight-title">${title}</h4>
      <ul class="insight-list">${list}</ul>
    `;
    materialsEl.append(section);
  }
}

function renderSession(session) {
  sessionTitleEl.textContent = session.sessionTitle || "Synthetic Focus Group";
  researchLensEl.textContent =
    session.researchLens || "Personas, discussion turns, and synthesis will render here.";
  setStatus(session.progressLabel || session.status);
  setReportLink(session);
  renderPersonas(session.personas || []);
  renderTranscript(session.transcript || []);
  renderMaterials(session.materialsUsed || null);
  renderInsights(session.insights || null);

  if (session.status === "failed") {
    setStatus(session.error || "Simulation failed");
    submitButton.disabled = false;
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  if (session.status === "completed") {
    submitButton.disabled = false;
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }
}

async function pollSession(sessionId) {
  const response = await fetch(`/api/sessions/${sessionId}`);
  if (!response.ok) {
    throw new Error("Unable to fetch session");
  }

  const session = await response.json();
  renderSession(session);
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();

  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }

  submitButton.disabled = true;
  setStatus("Starting simulation");
  setReportLink(null);
  renderPersonas([]);
  renderTranscript([]);
  renderMaterials(null);
  renderInsights(null);

  const payload = new FormData();
  payload.append("model", document.querySelector("#model").value.trim());
  payload.append("demographic", document.querySelector("#demographic").value.trim());
  payload.append("product", document.querySelector("#product").value.trim());
  payload.append("goal", document.querySelector("#goal").value.trim());
  payload.append("agentCount", String(Number(document.querySelector("#agentCount").value)));
  payload.append("rounds", String(Number(document.querySelector("#rounds").value)));
  payload.append("tone", document.querySelector("#tone").value);
  payload.append("castingNotes", document.querySelector("#castingNotes").value.trim());
  payload.append("websiteUrls", document.querySelector("#websiteUrls").value.trim());
  payload.append("imageUrls", document.querySelector("#imageUrls").value.trim());

  for (const file of document.querySelector("#referenceImages").files) {
    payload.append("referenceImages", file);
  }

  try {
    const response = await fetch("/api/sessions", {
      method: "POST",
      body: payload
    });

    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || "Unable to start simulation");
    }

    await pollSession(data.sessionId);
    pollTimer = setInterval(() => {
      pollSession(data.sessionId).catch((error) => {
        setStatus(error.message);
        submitButton.disabled = false;
        clearInterval(pollTimer);
        pollTimer = null;
      });
    }, 1500);
  } catch (error) {
    setStatus(error.message || "Unable to start simulation");
    submitButton.disabled = false;
  }
});

checkHealth();
