
import Busboy from "busboy";

export function parseMultipart(req) {
  return new Promise((resolve, reject) => {
    const fields = {};
    const files = [];

    let totalSize = 0;
    let failed = false;

    let parser;

    try {
      parser = Busboy({
        headers: req.headers,
        limits: {
          files: 100,
          fileSize: 2 * 1024 * 1024,
          fields: 100
        }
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

      stream.on("data", (chunk) => {
        size += chunk.length;
        totalSize += chunk.length;

        if (totalSize > 4 * 1024 * 1024) {
          failed = true;
          stream.resume();
          return;
        }

        chunks.push(chunk);
      });

      stream.on("limit", () => {
        failed = true;
      });

      stream.on("end", () => {
        if (failed || fieldname !== "projectFiles") return;

        const safePath = String(info.filename || "file")
          .replace(/\\/g, "/")
          .split("/")
          .filter(part =>
            part && part !== "." && part !== ".."
          )
          .join("/");

        files.push({
          path: safePath,
          buffer: Buffer.concat(chunks)
        });
      });
    });

    parser.on("error", reject);

    parser.on("finish", () => {
      if (failed) {
        reject(new Error("Upload too large. Maximum 4 MB."));
        return;
      }

      resolve({ fields, files });
    });

    req.pipe(parser);
  });
          }
