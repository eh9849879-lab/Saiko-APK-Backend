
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

    if (!run) {
      return res.status(200).json({
        success: true,
        buildId,
        status: "queued",
        progress: 5,
        downloadUrl: null
      });
    }

    const { data: jobsData } =
      await github.actions.listJobsForWorkflowRun({
        owner,
        repo,
        run_id: run.id,
        per_page: 100
      });

    const jobs = jobsData.jobs.map(job => ({
      name: job.name,
      status: job.status,
      conclusion: job.conclusion,
      steps: (job.steps || []).map(step => ({
        name: step.name,
        status: step.status,
        conclusion: step.conclusion
      }))
    }));

    let status = "running";
    let progress = 50;

    if (run.status === "queued") {
      status = "queued";
      progress = 5;
    } else if (run.status === "completed") {
      status = run.conclusion === "success" ? "completed" : "failed";
      progress = 100;
    }

    let downloadUrl = null;

    if (status === "completed") {
      const { data: artifactsData } =
        await github.actions.listWorkflowRunArtifacts({
          owner,
          repo,
          run_id: run.id
        });

      const artifact = artifactsData.artifacts.find(
        item => item.name === `saiko-build-${buildId}` && !item.expired
      );

      if (artifact) {
        downloadUrl =
          `/api/builds/download?buildId=${encodeURIComponent(buildId)}`;
      }
    }

    return res.status(200).json({
      success: true,
      buildId,
      status,
      progress,
      message: run.conclusion || run.status,
      downloadUrl,
      runUrl: run.html_url,
      jobs
    });

  } catch (error) {
    console.error("STATUS ERROR:", error);

    return res.status(500).json({
      success: false,
      message: error.message || "Status check failed"
    });
  }
    }
