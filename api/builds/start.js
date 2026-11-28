import { randomUUID } from "node:crypto";
import { parseMultipart } from "../../lib/multipart.js";
import { createProjectBranch, startGitHubBuild } from "../../lib/github.js";

export const config = { api: { bodyParser: false } };

function cors(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-API-Key");
}

function authorized(req) {
  const expected = process.env.BUILDER_API_KEY;
  const received = req.headers["x-api-key"] ||
    req.headers.authorization?.replace(/^Bearer\s+/i, "");
  return Boolean(expected && received && received === expected);
}

export default async function handler(req, res) {
  cors(req, res);

  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") {
    return res.status(405).json({ success: false, message: "POST method required" });
  }
  if (!authorized(req)) {
    return res.status(401).json({ success: false, message: "Invalid API key" });
  }

  try {
    const { fields, files } = await parseMultipart(req);

    if (!files.length) {
      return res.status(400).json({ success: false, message: "Project files missing" });
    }

    const format = String(fields.format || "apk").toLowerCase();
    if (!["apk", "aab", "both"].includes(format)) {
      return res.status(400).json({ success: false, message: "Invalid build format" });
    }

    let config = {};
    let permissions = [];
    try {
      config = JSON.parse(fields.config || "{}");
      permissions = JSON.parse(fields.permissions || "[]");
    } catch {
      return res.status(400).json({ success: false, message: "Invalid configuration JSON" });
    }
    if (!config || typeof config !== "object" || Array.isArray(config)) {
      return res.status(400).json({ success: false, message: "Configuration must be an object" });
    }
    if (!Array.isArray(permissions)) {
      return res.status(400).json({ success: false, message: "Permissions must be an array" });
    }

    const buildId = randomUUID();
    const branch = `build-${buildId}`;

    await createProjectBranch(branch, files);
    await startGitHubBuild(branch, {
      build_id: buildId,
      project_path: `projects/${branch}`,
      format,
      project_name: String(fields.projectName || config.appName || "SaikoApp").slice(0, 60),
      config_json: JSON.stringify(config),
      permissions_json: JSON.stringify(permissions)
    });

    return res.status(202).json({
      success: true,
      buildId,
      branch,
      status: "queued",
      message: "Project uploaded and GitHub build workflow dispatched"
    });
  } catch (error) {
    console.error("BUILD START ERROR:", error);
    return res.status(500).json({
      success: false,
      message: error?.message || "Build could not be started"
    });
  }
    }
    
