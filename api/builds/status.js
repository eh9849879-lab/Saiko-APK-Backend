
import { getGitHub, getRepoConfig } from "../../lib/github.js";

function authorized(req) {
  const expected = process.env.BUILDER_API_KEY;
  const received =
    req.headers["x-api-key"] ||
    req.headers.authorization?.replace(/^Bearer\s+/i, "");

  return Boolean(expected && received === expected);
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({
      success: false,
      message: "GET method required"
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

    if (!run) {
      return res.status(200).json({
        success: true,
        buildId,
        status: "queued",
        progress: 5,
        message: "Waiting for GitHub Actions"
      });
    }

    let status = "running";
    let progress = 50;

    if (run.status === "queued") {
      status = "queued";
      progress = 5;
    } else if (run.status === "in_progress") {
      status = "running";
      progress = 50;
    } else if (run.status === "completed") {
      if (run.conclusion === "success") {
        status = "completed";
        progress = 100;
      } else {
        status = "failed";
        progress = 100;
      }
    }

    return res.status(200).json({
      success: true,
      buildId,
      status,
      progress,
      message: run.conclusion || run.status,
      logs: [],
      downloadUrl: null,
      runUrl: run.html_url
    });

  } catch (error) {
    console.error("BUILD STATUS ERROR:", error);

    return res.status(500).json({
      success: false,
      message: error.message || "Status check failed"
    });
  }
          }
