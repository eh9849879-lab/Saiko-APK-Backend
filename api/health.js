
export default function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({
      ok: false,
      message: "Method not allowed"
    });
  }

  const githubConfigured = Boolean(
    process.env.GITHUB_TOKEN &&
    process.env.GITHUB_OWNER &&
    process.env.GITHUB_REPO
  );

  return res.status(200).json({
    ok: true,
    service: "Saiko APK Backend",
    status: "online",
    githubConfigured,
    buildSystem: "GitHub Actions",
    timestamp: new Date().toISOString()
  });
}
