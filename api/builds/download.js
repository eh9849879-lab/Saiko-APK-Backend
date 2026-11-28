
import { Readable } from "node:stream";
import { getGitHub, getRepoConfig } from "../../lib/github.js";

function authorized(req) {
  const expected = process.env.BUILDER_API_KEY;
  const received =
    req.headers["x-api-key"] ||
    req.headers.authorization?.replace(/^Bearer\s+/i, "");

  return Boolean(expected && received === expected);
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization, X-API-Key"
  );

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  if (req.method !== "GET") {
    return res.status(405).json({
      success: false,
      message: "GET required"
    });
  }

  if (!authorized(req)) {
    return res.status(401).json({
      success: false,
      message: "Invalid API key"
    });
  }

  try {
    const buildId = String(req.query.buildId || "");

    if (!/^[a-f0-9-]{36}$/i.test(buildId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid build ID"
      });
    }

    const github = getGitHub();
    const { owner, repo } = getRepoConfig();
    const branch = `build-${buildId}`;

    const { data } = await github.actions.listWorkflowRuns({
      owner,
      repo,
      workflow_id: "android-build.yml",
      branch,
      per_page: 1
    });

    const run = data.workflow_runs?.[0];

    if (!run || run.status !== "completed" || run.conclusion !== "success") {
      return res.status(409).json({
        success: false,
        message: "Build is not completed successfully"
      });
    }

    const { data: artifactsData } =
      await github.actions.listWorkflowRunArtifacts({
        owner,
        repo,
        run_id: run.id
      });

    const artifact = artifactsData.artifacts.find(
      item => item.name === `saiko-build-${buildId}` && !item.expired
    );

    if (!artifact) {
      return res.status(404).json({
        success: false,
        message: "Build artifact not found or expired"
      });
    }

    const token = process.env.GITHUB_TOKEN;

    const response = await fetch(
      `https://api.github.com/repos/${owner}/${repo}/actions/artifacts/${artifact.id}/zip`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28"
        },
        redirect: "follow"
      }
    );

    if (!response.ok || !response.body) {
      throw new Error(`GitHub download failed: ${response.status}`);
    }

    res.setHeader("Content-Type", "application/zip");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="saiko-build-${buildId}.zip"`
    );
    res.setHeader("Cache-Control", "no-store");

    Readable.fromWeb(response.body).pipe(res);

  } catch (error) {
    console.error("DOWNLOAD ERROR:", error);

    if (!res.headersSent) {
      return res.status(500).json({
        success: false,
        message: error.message || "Download failed"
      });
    }

    res.end();
  }
      }
        
