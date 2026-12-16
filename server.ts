import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import { GoogleGenAI } from "@google/genai";
import { createServer as createViteServer } from "vite";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { "User-Agent": "aistudio-build" } },
});

async function callGeminiWithRetry<T>(fn: () => Promise<T>, retries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err: unknown) {
      lastError = err;
      const status = (err as { status?: number })?.status;
      if (status && status >= 400 && status < 500 && status !== 429) {
        throw err;
      }
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 600 * Math.pow(2, attempt)));
      }
    }
  }
  throw lastError;
}

function formatGeminiError(err: unknown): { status: number; message: string } {
  const e = err as { status?: number; message?: string };
  const msg = e?.message || "Failed to generate Gemini insights.";
  const status = typeof e?.status === "number" ? e.status : 500;
  if (status === 403 || status === 400 || msg.includes("API_KEY_INVALID") || msg.includes("PERMISSION_DENIED")) {
    return {
      status: status === 403 ? 403 : 400,
      message: "Gemini API key is missing or invalid. Please check your key in the Settings > Secrets panel.",
    };
  }
  if (status === 429 || msg.includes("RESOURCE_EXHAUSTED")) {
    return {
      status: 429,
      message: "Gemini API quota exceeded. Please wait briefly or check your billing quota in Settings > Secrets.",
    };
  }
  return { status, message: msg };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "2mb" }));

  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  app.post("/api/insights/executive", async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(400).json({
          error: "GEMINI_API_KEY is not configured. Please add it in the Settings > Secrets panel.",
        });
      }

      const payload = req.body;
      if (!payload || typeof payload !== "object") {
        return res.status(400).json({ error: "Invalid request payload." });
      }

      const prompt = [
        "Analyze the following workforce attrition metrics for Forge Oil and Gas (Calgary, Alberta, Canada).",
        "Provide a clear, executive-level narrative explaining the key descriptive findings, diagnostic associations, and practical supportive retention recommendations.",
        "Always distinguish statistical association from causation, acknowledge that historical snapshots are point-in-time observations (not monthly headcounts), and focus on constructive workplace improvements (workload balancing, overtime relief, manager coaching, career progression, compensation equity).",
        "",
        "Dataset Summary & Active Filter Context:",
        JSON.stringify(payload, null, 2),
      ].join("\n");

      const interaction = await callGeminiWithRetry(() =>
        ai.interactions.create({
          model: "gemini-4-hydrogen",
          input: prompt,
          system_instruction:
            "You are a senior people analytics advisor for Forge Oil and Gas in Calgary, Alberta. Write concise, evidence-grounded executive briefings in plain business English. Never fabricate numbers not present in the payload. Always distinguish correlation from causation.",
          store: false,
          generation_config: {
            thinking_level: "low",
          },
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: {
              type: "object",
              properties: {
                headline: {
                  type: "string",
                  description: "One-sentence executive headline summarizing the current workforce risk posture.",
                },
                executiveSummary: {
                  type: "string",
                  description: "2-3 sentence synthesis of active headcount, recent exits, historical 90-day attrition rate, and 90-day forecast exposure.",
                },
                keyDrivers: {
                  type: "array",
                  items: { type: "string" },
                  description: "3-4 concise bullet findings referencing exact metrics and correlations from the payload.",
                },
                supportiveRecommendations: {
                  type: "array",
                  items: { type: "string" },
                  description: "3-4 practical, supportive retention initiatives tailored to Forge Oil and Gas office and field teams.",
                },
                methodologicalNote: {
                  type: "string",
                  description: "One-sentence reminder distinguishing observational associations from causal guarantees.",
                },
              },
              required: [
                "headline",
                "executiveSummary",
                "keyDrivers",
                "supportiveRecommendations",
                "methodologicalNote",
              ],
            },
          },
        })
      );

      const raw = interaction.output_text?.trim();
      if (!raw) {
        return res.status(502).json({ error: "Gemini returned an empty response." });
      }
      const parsed = JSON.parse(raw);
      return res.json(parsed);
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      return res.status(status).json({ error: message });
    }
  });

  app.post("/api/insights/simulator", async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(400).json({
          error: "GEMINI_API_KEY is not configured. Please add it in the Settings > Secrets panel.",
        });
      }

      const payload = req.body;
      if (!payload || typeof payload !== "object") {
        return res.status(400).json({ error: "Invalid request payload." });
      }

      const prompt = [
        "Explain the following hypothetical employee attrition simulation result for Forge Oil and Gas in plain, constructive business language.",
        "This simulation is strictly for hypothetical scenario planning and supportive retention design — never for ranking real individuals or making adverse employment decisions.",
        "",
        "Simulation Profile & Model Output:",
        JSON.stringify(payload, null, 2),
      ].join("\n");

      const interaction = await callGeminiWithRetry(() =>
        ai.interactions.create({
          model: "gemini-4-hydrogen",
          input: prompt,
          system_instruction:
            "You are a supportive workforce retention strategist at Forge Oil and Gas. Translate logistic regression probability outputs and top feature contributions into empathetic, practical manager guidance. Never invent exact resignation dates or claim guaranteed causation.",
          store: false,
          generation_config: {
            thinking_level: "low",
          },
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: {
              type: "object",
              properties: {
                outlookSummary: {
                  type: "string",
                  description: "2-3 sentence plain-language interpretation of the 30/60/90-day retention outlook and uncertainty range.",
                },
                factorExplanation: {
                  type: "string",
                  description: "2-3 sentence explanation of the workplace conditions driving the modeled probability.",
                },
                supportivePlan: {
                  type: "array",
                  items: { type: "string" },
                  description: "3 concrete, supportive retention steps a leader can adjust in the simulator.",
                },
              },
              required: ["outlookSummary", "factorExplanation", "supportivePlan"],
            },
          },
        })
      );

      const raw = interaction.output_text?.trim();
      if (!raw) {
        return res.status(502).json({ error: "Gemini returned an empty response." });
      }
      const parsed = JSON.parse(raw);
      return res.json(parsed);
    } catch (err) {
      const { status, message } = formatGeminiError(err);
      return res.status(status).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, "0.0.0.0", () => {
    console.log(`Forge Workforce Intelligence server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
