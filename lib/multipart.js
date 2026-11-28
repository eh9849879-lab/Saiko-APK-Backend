import Busboy from "busboy";
import { unzipSync } from "fflate";

const MAX_UPLOAD = 4 * 1024 * 1024;
const MAX_FILE = 2 * 1024 * 1024;
const MAX_FILES = 100;

function cleanPath(input) {
  let value = String(input || "").replace(/\\/g, "/");
  // Reject absolute paths, drive paths and traversal instead of silently accepting them.
  if (!value || value.startsWith("/") || /^[a-zA-Z]:/.test(value)) {
    throw new Error("Invalid project file path");
  }
  const parts = value.split("/");
  if (parts.some(p => !p || p === "." || p === "..")) {
    throw new Error("Invalid project file path: " + value);
  }
  return parts.join("/");
}

function normalizeRoot(files) {
  if (!files.length) return files;
  const paths = files.map(f => f.path);
  // If every file is inside the same single wrapper folder, remove that folder.
  const first = paths[0].split("/");
  if (first.length > 1) {
    const prefix = first[0] + "/";
    if (paths.every(p => p.startsWith(prefix))) {
      for (const file of files) file.path = file.path.slice(prefix.length);
    }
  }
  return files;
}

function extractArchive(buffer) {
  let entries;
  try {
    entries = unzipSync(new Uint8Array(buffer));
  } catch {
    throw new Error("Invalid or damaged ZIP archive");
  }

  const extracted = [];
  let total = 0;

  for (const [rawPath, data] of Object.entries(entries)) {
    if (rawPath.endsWith("/")) continue;
    const path = cleanPath(rawPath);
    const bytes = Buffer.from(data);
    if (!bytes.length) continue;
    if (bytes.length > MAX_FILE) {
      throw new Error(`File too large in ZIP: ${path} (max 2 MB)`);
    }
    total += bytes.length;
    if (total > MAX_UPLOAD) throw new Error("Extracted ZIP is too large (max 4 MB)");
    extracted.push({ path, buffer: bytes });
    if (extracted.length > MAX_FILES) throw new Error("ZIP contains too many files (max 100)");
  }

  return normalizeRoot(extracted);
}

export function parseMultipart(req) {
  return new Promise((resolve, reject) => {
    const fields = {};
    const files = [];
    let totalSize = 0;
    let failed = null;
    let parser;

    try {
      parser = Busboy({
        headers: req.headers,
        limits: { files: MAX_FILES + 1, fileSize: MAX_UPLOAD, fields: 100 }
      });
    } catch (error) {
      reject(error);
      return;
    }

    parser.on("field", (name, value) => {
      fields[name] = value;
    });

    parser.on("file", (fieldname, stream, info) => {
      const chunks = [];
      let size = 0;

      stream.on("data", chunk => {
        size += chunk.length;
        totalSize += chunk.length;
        if (size > MAX_UPLOAD || totalSize > MAX_UPLOAD) {
          failed = new Error("Upload too large. Maximum 4 MB.");
          stream.resume();
          return;
        }
        chunks.push(chunk);
      });

      stream.on("limit", () => {
        failed = new Error("Uploaded file is too large.");
      });

      stream.on("end", () => {
        if (failed) return;
        if (fieldname !== "projectFiles" && fieldname !== "projectArchive") return;

        const buffer = Buffer.concat(chunks);
        if (fieldname === "projectArchive") {
          try {
            if (!/\.zip$/i.test(info.filename || "")) {
              throw new Error("Project archive must be a .zip file");
            }
            files.push(...extractArchive(buffer));
          } catch (error) {
            failed = error;
          }
          return;
        }

        try {
          files.push({
            path: cleanPath(info.filename || "file"),
            buffer
          });
        } catch (error) {
          failed = error;
        }
      });
    });

    parser.on("filesLimit", () => {
      failed = new Error("Too many uploaded files.");
    });
    parser.on("error", reject);
    parser.on("finish", () => {
      if (failed) return reject(failed);
      if (files.length > MAX_FILES) return reject(new Error("Project contains too many files (max 100)"));

      const normalized = normalizeRoot(files);
      const seen = new Set();
      for (const file of normalized) {
        if (seen.has(file.path)) return reject(new Error("Duplicate project file: " + file.path));
        seen.add(file.path);
      }
      if (!normalized.some(f => f.path.toLowerCase() === "index.html")) {
        return reject(new Error("index.html must be in the project root. Check your ZIP/folder structure."));
      }
      resolve({ fields, files: normalized });
    });

    req.pipe(parser);
  });
}
