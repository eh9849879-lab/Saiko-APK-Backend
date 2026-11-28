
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

    const { data } = await github.actions.listWorkflowRuns({
      owner,
      repo,
      workflow_id: "android-build.yml",
      branch: `build-${buildId}`,
      per_page: 1
    });

    const run = data.workflow_runs?.[0];

    if (!run) {
      return res.status(404).json({
        success: false,
        message: "Build run not found"
      });
    }

    const { data: result } =
      await github.actions.listJobsForWorkflowRun({
        owner,
        repo,
        run_id: run.id,
        per_page: 100
      });

    return res.status(200).json({
      success: true,
      buildId,
      status: run.status,
      conclusion: run.conclusion,
      runUrl: run.html_url,
      jobs: result.jobs.map(job => ({
        name: job.name,
        status: job.status,
        conclusion: job.conclusion,
        startedAt: job.started_at,
        completedAt: job.completed_at,
        steps: (job.steps || []).map(step => ({
          name: step.name,
          status: step.status,
          conclusion: step.conclusion
        }))
      }))
    });

  } catch (error) {
    console.error("LOGS ERROR:", error);

    return res.status(500).json({
      success: false,
      message: error.message || "Logs request failed"
    });
  }
          }
