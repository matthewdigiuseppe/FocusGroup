const express = require("express");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const multer = require("multer");

const app = express();
const port = process.env.PORT || 3000;
const sessions = new Map();
const defaultModel = process.env.GEMINI_MODEL || "gemini-3.1-pro-preview";
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    files: 4,
    fileSize: 6 * 1024 * 1024
  },
  fileFilter: (_req, file, callback) => {
    callback(null, file.mimetype.startsWith("image/"));
  }
});

app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

function parseSessionUpload(req, res, next) {
  if (!req.is("multipart/form-data")) {
    return next();
  }

  return upload.array("referenceImages", 4)(req, res, next);
}

function getGeminiApiKey() {
  if (process.env.GEMINI_API_KEY) {
    return process.env.GEMINI_API_KEY.trim();
  }

  const fallbackPath = path.join(__dirname, "gemini_apkey.txt");

  if (fs.existsSync(fallbackPath)) {
    return fs.readFileSync(fallbackPath, "utf8").trim();
  }

  throw new Error(
    "Missing Gemini API key. Set GEMINI_API_KEY or add gemini_apkey.txt in the project root."
  );
}

function createSession(input) {
  const id = crypto.randomUUID();
  const session = {
    id,
    createdAt: new Date().toISOString(),
    status: "queued",
    progressLabel: "Queued",
    input,
    personas: [],
    transcript: [],
    insights: null,
    error: null
  };

  sessions.set(id, session);
  return session;
}

function updateSession(sessionId, patch) {
  const session = sessions.get(sessionId);
  if (!session) {
    return;
  }

  Object.assign(session, patch);
}

function getJsonBlock(text) {
  const fenced = text.match(/```json\s*([\s\S]*?)```/i);
  if (fenced) {
    return fenced[1];
  }

  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start !== -1 && end !== -1 && end > start) {
    return text.slice(start, end + 1);
  }

  throw new Error("Model did not return valid JSON.");
}

async function callGemini({ apiKey, model, prompt, temperature = 0.8 }) {
  const response = await callGeminiWithParts({
    apiKey,
    model,
    parts: [{ text: prompt }],
    temperature
  });

  return response.parsed;
}

async function callGeminiWithParts({ apiKey, model, parts, tools = [], temperature = 0.8 }) {
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        generationConfig: {
          temperature,
          responseMimeType: "application/json"
        },
        tools,
        contents: [
          {
            role: "user",
            parts
          }
        ]
      })
    }
  );

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Gemini request failed: ${response.status} ${errorText}`);
  }

  const data = await response.json();
  const text = data.candidates?.[0]?.content?.parts
    ?.map((part) => part.text || "")
    .join("")
    .trim();

  if (!text) {
    throw new Error("Gemini returned an empty response.");
  }

  return {
    parsed: JSON.parse(getJsonBlock(text)),
    raw: data
  };
}

function splitUrls(value) {
  return String(value || "")
    .split(/\r?\n/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function sanitizeUrls(urls, allowedProtocols) {
  const unique = [];
  const seen = new Set();

  for (const value of urls) {
    try {
      const parsed = new URL(value);
      if (!allowedProtocols.includes(parsed.protocol)) {
        continue;
      }

      const normalized = parsed.toString();
      if (!seen.has(normalized)) {
        seen.add(normalized);
        unique.push(normalized);
      }
    } catch (_error) {
      continue;
    }
  }

  return unique;
}

function toInlineImagePart(file) {
  return {
    inlineData: {
      mimeType: file.mimetype || "image/png",
      data: file.buffer.toString("base64")
    }
  };
}

function buildMaterialBrief(input) {
  const sections = [];

  if (input.websiteUrls.length) {
    sections.push(
      [
        "Public website references available through Gemini URL context:",
        ...input.websiteUrls.map((url) => `- ${url}`)
      ].join("\n")
    );
  }

  if (input.imageUrls.length) {
    sections.push(
      [
        "Public image references available through Gemini URL context:",
        ...input.imageUrls.map((url) => `- ${url}`)
      ].join("\n")
    );
  }

  if (input.uploadedImages.length) {
    sections.push(
      [
        "Local uploaded images attached after this prompt:",
        ...input.uploadedImages.map((name, index) => `- Upload ${index + 1}: ${name}`)
      ].join("\n")
    );
  }

  if (!sections.length) {
    return "No external websites or images were provided.";
  }

  return sections.join("\n\n");
}

function normalizeMaterialSources(raw) {
  const metadata = raw?.candidates?.[0]?.urlContextMetadata?.urlMetadata;
  if (!Array.isArray(metadata)) {
    return [];
  }

  return metadata.map((item) => ({
    url: item.url || "",
    retrievedUrl: item.retrievedUrl || "",
    title: item.title || "",
    status: item.urlRetrievalStatus || "URL_RETRIEVAL_STATUS_UNSPECIFIED"
  }));
}

function buildSimulationPrompt(input) {
  return `
You are a product researcher and conversation simulator creating a synthetic focus group.

Return JSON with this exact top-level shape:
{
  "sessionTitle": string,
  "researchLens": string,
  "personas": [
    {
      "id": string,
      "name": string,
      "headline": string,
      "demographicSnapshot": string,
      "personality": string,
      "motivations": [string],
      "objections": [string],
      "buyingStyle": string,
      "voice": string
    }
  ],
  "transcript": [
    {
      "speakerId": string,
      "speakerName": string,
      "round": number,
      "message": string,
      "sentiment": "positive" | "mixed" | "negative",
      "signals": [string]
    }
  ],
  "insights": {
    "summary": string,
    "topThemes": [string],
    "strongestAppeals": [string],
    "largestBarriers": [string],
    "messageAdvice": [string],
    "productMoves": [string],
    "segmentNotes": [
      {
        "personaId": string,
        "personaName": string,
        "takeaway": string
      }
    ]
  }
}

Session setup:
- Target demographic: ${input.demographic}
- Product or concept: ${input.product}
- Research objective: ${input.goal}
- Tone: ${input.tone}
- Agent count: ${input.agentCount}
- Discussion rounds: ${input.rounds}
- Casting notes: ${input.castingNotes || "None provided"}

Research materials:
${buildMaterialBrief(input)}

Requirements:
- Create exactly ${input.agentCount} personas.
- Personas must feel plausible for the target demographic, not caricatured.
- Vary age, life stage, budget sensitivity, risk tolerance, and enthusiasm.
- Use the provided websites and images as research stimulus when available.
- Let participants react to claims, visuals, copy, pricing, and tone from those materials.
- If a website or image conflicts with the written product description, mention that tension.
- Transcript must contain exactly ${input.agentCount * input.rounds} turns.
- In each round, each persona speaks exactly once.
- "round" must be a zero-based integer, so the first round is 0.
- Each transcript message must be 2 to 4 sentences.
- Make the speakers respond to the product and to each other, with occasional disagreement.
- Every message should include a concrete reason, reaction, or objection.
- Keep the tone aligned to "${input.tone}".
- "signals" should capture notable product or messaging cues from that turn.
- Insights must clearly reflect evidence from the transcript and call out disagreements.
- "productMoves" should be concrete next actions for product or GTM.
- "headline" should feel like a casting note.
- "voice" should explain how the person sounds in conversation.
- If no useful external material is available, continue based on the product description alone.
`.trim();
}

async function runSimulation(sessionId) {
  const session = sessions.get(sessionId);
  if (!session) {
    return;
  }

  const apiKey = getGeminiApiKey();
  const model = session.input.model;
  const prompt = buildSimulationPrompt(session.input);
  const imageUploads = Array.isArray(session.privateImageUploads) ? session.privateImageUploads : [];
  const parts = [{ text: prompt }, ...imageUploads.map(toInlineImagePart)];
  const tools =
    session.input.websiteUrls.length || session.input.imageUrls.length ? [{ url_context: {} }] : [];

  updateSession(sessionId, {
    status: "running",
    progressLabel: "Running synthetic focus group"
  });

  const response = await callGeminiWithParts({
    apiKey,
    model,
    parts,
    tools,
    temperature: 0.95
  });
  const simulation = response.parsed;

  updateSession(sessionId, {
    status: "completed",
    progressLabel: "Complete",
    personas: simulation.personas || [],
    transcript: (simulation.transcript || []).map((turn) => ({
      id: crypto.randomUUID(),
      role: "participant",
      speakerId: String(turn.speakerId || ""),
      speakerName: String(turn.speakerName || "Participant"),
      round: Number.isInteger(turn.round) ? turn.round : 0,
      message: String(turn.message || ""),
      sentiment: ["positive", "mixed", "negative"].includes(turn.sentiment)
        ? turn.sentiment
        : "mixed",
      signals: Array.isArray(turn.signals) ? turn.signals : []
    })),
    sessionTitle: simulation.sessionTitle || "Synthetic Focus Group",
    researchLens: simulation.researchLens || "",
    insights: simulation.insights || null,
    materialsUsed: {
      websiteUrls: session.input.websiteUrls,
      imageUrls: session.input.imageUrls,
      uploadedImages: session.input.uploadedImages,
      retrievedSources: normalizeMaterialSources(response.raw)
    }
  });

  session.privateImageUploads = [];
}

app.post("/api/sessions", parseSessionUpload, async (req, res) => {
  const {
    demographic,
    product,
    goal,
    agentCount,
    tone,
    rounds,
    castingNotes,
    model,
    websiteUrls,
    imageUrls
  } = req.body || {};

  if (!demographic || !product || !goal || !agentCount || !tone || !rounds) {
    return res.status(400).json({
      error: "demographic, product, goal, agentCount, tone, and rounds are required"
    });
  }

  const parsedAgentCount = Number(agentCount);
  const parsedRounds = Number(rounds);

  if (!Number.isInteger(parsedAgentCount) || parsedAgentCount < 3 || parsedAgentCount > 8) {
    return res.status(400).json({
      error: "agentCount must be an integer between 3 and 8"
    });
  }

  if (!Number.isInteger(parsedRounds) || parsedRounds < 2 || parsedRounds > 5) {
    return res.status(400).json({
      error: "rounds must be an integer between 2 and 5"
    });
  }

  const parsedModel = String(model || defaultModel).trim();
  const parsedWebsiteUrls = sanitizeUrls(splitUrls(websiteUrls), ["http:", "https:"]).slice(0, 5);
  const parsedImageUrls = sanitizeUrls(splitUrls(imageUrls), ["http:", "https:"]).slice(0, 5);
  const imageUploads = Array.isArray(req.files) ? req.files : [];

  if (!parsedModel) {
    return res.status(400).json({
      error: "model is required"
    });
  }

  const session = createSession({
    demographic,
    product,
    goal,
    agentCount: parsedAgentCount,
    tone,
    rounds: parsedRounds,
    castingNotes: castingNotes ? String(castingNotes).trim() : "",
    model: parsedModel,
    websiteUrls: parsedWebsiteUrls,
    imageUrls: parsedImageUrls,
    uploadedImages: imageUploads.map((file) => file.originalname)
  });
  Object.defineProperty(session, "privateImageUploads", {
    value: imageUploads,
    writable: true,
    enumerable: false
  });

  runSimulation(session.id).catch((error) => {
    updateSession(session.id, {
      status: "failed",
      progressLabel: "Failed",
      error: error.message
    });
  });

  return res.status(202).json({ sessionId: session.id });
});

app.get("/api/sessions/:sessionId", (req, res) => {
  const session = sessions.get(req.params.sessionId);

  if (!session) {
    return res.status(404).json({ error: "Session not found" });
  }

  return res.json(session);
});

app.get("/api/health", (_req, res) => {
  let hasKey = false;

  try {
    hasKey = Boolean(getGeminiApiKey());
  } catch (_error) {
    hasKey = false;
  }

  res.json({
    ok: true,
    model: defaultModel,
    hasKey
  });
});

app.listen(port, () => {
  console.log(`Focus Group Simulator running at http://localhost:${port}`);
});
