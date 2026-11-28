import { Octokit } from "@octokit/rest";

export function getGitHub() {
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw new Error("GITHUB_TOKEN is missing");
  return new Octokit({ auth: token });
}

export function getRepoConfig() {
  const owner = process.env.GITHUB_OWNER;
  const repo = process.env.GITHUB_REPO;
  if (!owner || !repo) throw new Error("GitHub repository settings are missing");
  return { owner, repo };
}

export async function createProjectBranch(branch, files) {
  if (!Array.isArray(files) || !files.length) throw new Error("Project files are missing");
  if (!/^build-[a-f0-9-]{36}$/i.test(branch)) throw new Error("Invalid build branch name");

  const github = getGitHub();
  const { owner, repo } = getRepoConfig();
  const { data: repository } = await github.repos.get({ owner, repo });
  const baseBranch = repository.default_branch;

  const { data: baseRef } = await github.git.getRef({
    owner, repo, ref: `heads/${baseBranch}`
  });
  const baseCommitSha = baseRef.object.sha;

  const { data: baseCommit } = await github.git.getCommit({
    owner, repo, commit_sha: baseCommitSha
  });
  const baseTreeSha = baseCommit.tree.sha;

  const seen = new Set();
  const treeItems = await Promise.all(files.map(async file => {
    const safePath = String(file.path || "").replace(/\\/g, "/");
    const parts = safePath.split("/");
    if (!safePath || safePath.startsWith("/") ||
        parts.some(p => !p || p === "." || p === "..") ||
        /^[a-zA-Z]:/.test(safePath) || safePath.length > 240) {
      throw new Error("Invalid project file path: " + safePath);
    }
    if (seen.has(safePath)) throw new Error("Duplicate project file: " + safePath);
    seen.add(safePath);

    const content = Buffer.isBuffer(file.buffer) ? file.buffer : Buffer.from(file.buffer || []);
    const { data: blob } = await github.git.createBlob({
      owner, repo,
      content: content.toString("base64"),
      encoding: "base64"
    });
    return {
      path: `projects/${branch}/${safePath}`,
      mode: "100644",
      type: "blob",
      sha: blob.sha
    };
  }));

  const { data: tree } = await github.git.createTree({
    owner, repo, base_tree: baseTreeSha, tree: treeItems
  });
  const { data: commit } = await github.git.createCommit({
    owner, repo,
    message: `Upload project for ${branch}`,
    tree: tree.sha,
    parents: [baseCommitSha]
  });
  await github.git.createRef({
    owner, repo, ref: `refs/heads/${branch}`, sha: commit.sha
  });

  return { branch, commit: commit.sha };
}

export async function startGitHubBuild(branch, inputs) {
  const github = getGitHub();
  const { owner, repo } = getRepoConfig();
  await github.actions.createWorkflowDispatch({
    owner, repo, workflow_id: "android-build.yml", ref: branch, inputs
  });
  return true;
}
  
