
import { Octokit } from "@octokit/rest";

export function getGitHub() {
  const token = process.env.GITHUB_TOKEN;

  if (!token) {
    throw new Error("GITHUB_TOKEN is missing");
  }

  return new Octokit({ auth: token });
}

export function getRepoConfig() {
  const owner = process.env.GITHUB_OWNER;
  const repo = process.env.GITHUB_REPO;

  if (!owner || !repo) {
    throw new Error("GitHub repository settings are missing");
  }

  return { owner, repo };
}

export async function createProjectBranch(branch, files) {
  const github = getGitHub();
  const { owner, repo } = getRepoConfig();

  const { data: repository } = await github.repos.get({
    owner,
    repo
  });

  const baseBranch = repository.default_branch;

  const { data: baseRef } = await github.git.getRef({
    owner,
    repo,
    ref: `heads/${baseBranch}`
  });

  const baseSha = baseRef.object.sha;

  const blobs = await Promise.all(
    files.map(async (file) => {
      const { data } = await github.git.createBlob({
        owner,
        repo,
        content: file.buffer.toString("base64"),
        encoding: "base64"
      });

      return {
        path: `projects/${branch}/${file.path}`,
        mode: "100644",
        type: "blob",
        sha: data.sha
      };
    })
  );

  const { data: tree } = await github.git.createTree({
    owner,
    repo,
    base_tree: baseSha,
    tree: blobs
  });

  const { data: commit } = await github.git.createCommit({
    owner,
    repo,
    message: `Upload project for ${branch}`,
    tree: tree.sha,
    parents: [baseSha]
  });

  await github.git.createRef({
    owner,
    repo,
    ref: `refs/heads/${branch}`,
    sha: commit.sha
  });

  return { branch, commit: commit.sha };
}

export async function startGitHubBuild(branch, inputs) {
  const github = getGitHub();
  const { owner, repo } = getRepoConfig();

  await github.actions.createWorkflowDispatch({
    owner,
    repo,
    workflow_id: "android-build.yml",
    ref: branch,
    inputs
  });

  return true;
      }
