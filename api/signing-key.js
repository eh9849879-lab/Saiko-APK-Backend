
import { Octokit } from "@octokit/rest";
import sodium from "libsodium-wrappers";

export const config = {
  api: {
    bodyParser: {
      sizeLimit: "2mb"
    }
  }
};

function authorized(req) {
  const expected = process.env.BUILDER_API_KEY;
  const received =
    req.headers["x-api-key"] ||
    req.headers.authorization?.replace(/^Bearer\s+/i, "");

  return Boolean(expected && received === expected);
}

function encryptSecret(publicKey, value) {
  const encrypted = sodium.crypto_box_seal(
    sodium.from_string(value),
    sodium.from_base64(
      publicKey,
      sodium.base64_variants.ORIGINAL
    )
  );

  return sodium.to_base64(
    encrypted,
    sodium.base64_variants.ORIGINAL
  );
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization, X-API-Key"
  );

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  if (req.method !== "POST") {
    return res.status(405).json({
      success: false,
      message: "POST required"
    });
  }

  if (!authorized(req)) {
    return res.status(401).json({
      success: false,
      message: "Invalid API key"
    });
  }

  try {
    await sodium.ready;

    const {
      keystoreBase64,
      storePassword,
      keyAlias,
      keyPassword
    } = req.body || {};

    if (
      typeof keystoreBase64 !== "string" ||
      typeof storePassword !== "string" ||
      typeof keyAlias !== "string" ||
      typeof keyPassword !== "string"
    ) {
      return res.status(400).json({
        success: false,
        message: "All signing key fields are required"
      });
    }

    if (
      keystoreBase64.length > 1500000 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(keystoreBase64) ||
      !storePassword ||
      !keyAlias ||
      !keyPassword
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid signing key data"
      });
    }

    const token = process.env.GITHUB_TOKEN;
    const owner = process.env.GITHUB_OWNER;
    const repo = process.env.GITHUB_REPO;

    if (!token || !owner || !repo) {
      throw new Error("GitHub environment settings missing");
    }

    const github = new Octokit({ auth: token });

    const { data: key } = await github.actions.getRepoPublicKey({
      owner,
      repo
    });

    const secrets = {
      SIGNING_KEY_BASE64: keystoreBase64,
      SIGNING_STORE_PASSWORD: storePassword,
      SIGNING_KEY_ALIAS: keyAlias,
      SIGNING_KEY_PASSWORD: keyPassword
    };

    for (const [secretName, secretValue] of Object.entries(secrets)) {
      await github.actions.createOrUpdateRepoSecret({
        owner,
        repo,
        secret_name: secretName,
        encrypted_value: encryptSecret(key.key, secretValue),
        key_id: key.key_id
      });
    }

    return res.status(200).json({
      success: true,
      message: "Signing key saved securely in GitHub Secrets"
    });

  } catch (error) {
    console.error("SIGNING KEY ERROR:", error);

    return res.status(500).json({
      success: false,
      message: error.message || "Signing key setup failed"
    });
  }
  }
