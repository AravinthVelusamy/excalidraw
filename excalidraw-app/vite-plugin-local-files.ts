import fs from "fs/promises";

import path from "path";

import type { Plugin } from "vite";
import type { IncomingMessage, ServerResponse } from "http";

/**
 * Validates a relative path (file or directory) is safe.
 * Rejects paths with ".." segments or absolute paths.
 * Returns the normalized relative path or null if invalid.
 */
function sanitizePath(relativePath: string): string | null {
  // Reject empty, absolute, or paths starting with dots
  if (!relativePath || path.isAbsolute(relativePath)) {
    return null;
  }

  const normalized = path.normalize(relativePath);

  // Reject if normalization produces ".." traversal
  if (normalized.startsWith("..") || normalized.includes(`${path.sep}..`)) {
    return null;
  }

  // Reject if any segment is just dots
  const segments = normalized.split(path.sep);
  for (const seg of segments) {
    if (seg === "." || seg === "..") {
      return null;
    }
  }

  return normalized;
}

function sanitizeFilePath(relativePath: string): string | null {
  const sanitized = sanitizePath(relativePath);
  if (!sanitized || !sanitized.endsWith(".excalidraw")) {
    return null;
  }
  return sanitized;
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf-8")));
    req.on("error", reject);
  });
}

function sendJSON(
  res: ServerResponse,
  status: number,
  data: Record<string, unknown>,
) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(data));
}

const EMPTY_FILE_CONTENT = JSON.stringify(
  {
    type: "excalidraw",
    version: 2,
    source: "https://excalidraw.com",
    elements: [],
    appState: { viewBackgroundColor: "#ffffff" },
    files: {},
  },
  null,
  2,
);

export function localFilesPlugin(dirPath: string): Plugin {
  const resolvedDir = path.resolve(dirPath);

  return {
    name: "excalidraw-local-files",

    async configureServer(server) {
      // Validate directory exists at startup
      try {
        const stat = await fs.stat(resolvedDir);
        if (!stat.isDirectory()) {
          throw new Error(
            `VITE_APP_LOCAL_FILES_DIR is not a directory: ${resolvedDir}`,
          );
        }
      } catch (err: any) {
        if (err.code === "ENOENT") {
          // Auto-create the directory if it doesn't exist
          await fs.mkdir(resolvedDir, { recursive: true });
          // eslint-disable-next-line no-console
          console.log(`\n  Created local files directory: ${resolvedDir}\n`);
        } else {
          throw err;
        }
      }

      // eslint-disable-next-line no-console
      console.log(`\n  Local file management enabled: ${resolvedDir}\n`);

      // --- /api/dirs endpoints ---
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith("/api/dirs")) {
          return next();
        }

        const url = new URL(req.url, "http://localhost");
        const pathname = url.pathname;
        const method = req.method?.toUpperCase();

        try {
          // POST /api/dirs — create a new directory
          if (pathname === "/api/dirs" && method === "POST") {
            const body = JSON.parse(await readBody(req));
            const dirName: string = body.path?.trim();

            if (!dirName) {
              return sendJSON(res, 400, { error: "Path is required" });
            }

            const sanitized = sanitizePath(dirName);
            if (!sanitized) {
              return sendJSON(res, 400, { error: "Invalid directory path" });
            }

            const fullPath = path.join(resolvedDir, sanitized);
            await fs.mkdir(fullPath, { recursive: true });
            return sendJSON(res, 201, { path: sanitized, success: true });
          }

          return sendJSON(res, 404, { error: "Not found" });
        } catch (err) {
          // eslint-disable-next-line no-console
          console.error("Local dirs API error:", err);
          return sendJSON(res, 500, { error: "Internal server error" });
        }
      });

      // --- /api/files endpoints ---
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith("/api/files")) {
          return next();
        }

        const url = new URL(req.url, "http://localhost");
        const pathname = url.pathname;
        const method = req.method?.toUpperCase();

        try {
          // GET /api/files — list entries in a directory
          // Query param: ?path=subdir/nested (optional, defaults to root)
          if (pathname === "/api/files" && method === "GET") {
            const relDir = url.searchParams.get("path") || "";
            let targetDir = resolvedDir;

            if (relDir) {
              const sanitized = sanitizePath(relDir);
              if (!sanitized) {
                return sendJSON(res, 400, {
                  error: "Invalid directory path",
                });
              }
              targetDir = path.join(resolvedDir, sanitized);
            }

            let entries;
            try {
              entries = await fs.readdir(targetDir, { withFileTypes: true });
            } catch (err: any) {
              if (err.code === "ENOENT") {
                return sendJSON(res, 404, { error: "Directory not found" });
              }
              throw err;
            }

            const files = [];
            const directories = [];

            for (const entry of entries) {
              // Skip hidden files/dirs
              if (entry.name.startsWith(".")) {
                continue;
              }

              const entryPath = path.join(targetDir, entry.name);
              const stat = await fs.stat(entryPath);

              if (entry.isDirectory()) {
                directories.push({
                  name: entry.name,
                  lastModified: stat.mtimeMs,
                });
              } else if (entry.isFile() && entry.name.endsWith(".excalidraw")) {
                files.push({
                  name: entry.name,
                  lastModified: stat.mtimeMs,
                  size: stat.size,
                });
              }
            }

            // Sort directories alphabetically, files by lastModified desc
            directories.sort((a, b) => a.name.localeCompare(b.name));
            files.sort((a, b) => b.lastModified - a.lastModified);

            return sendJSON(res, 200, {
              path: relDir || "",
              directories,
              files,
            });
          }

          // POST /api/files — create new file
          // Body: { name, path? } where path is the subdirectory
          if (pathname === "/api/files" && method === "POST") {
            const body = JSON.parse(await readBody(req));
            let name: string = body.name?.trim();
            const subDir: string = body.path?.trim() || "";

            if (!name) {
              return sendJSON(res, 400, { error: "Name is required" });
            }

            if (!name.endsWith(".excalidraw")) {
              name = `${name}.excalidraw`;
            }

            // Build the relative file path
            const relFilePath = subDir ? `${subDir}/${name}` : name;
            const sanitized = sanitizeFilePath(relFilePath);
            if (!sanitized) {
              return sendJSON(res, 400, { error: "Invalid filename" });
            }

            const filePath = path.join(resolvedDir, sanitized);

            // Ensure parent directory exists
            await fs.mkdir(path.dirname(filePath), { recursive: true });

            try {
              await fs.access(filePath);
              return sendJSON(res, 409, { error: "File already exists" });
            } catch {
              // File does not exist, good to create
            }

            await fs.writeFile(filePath, EMPTY_FILE_CONTENT, "utf-8");
            return sendJSON(res, 201, { name: sanitized, success: true });
          }

          // Routes with file path: /api/files/:path
          // The path can contain slashes for nested dirs
          if (pathname.startsWith("/api/files/")) {
            const rawPath = decodeURIComponent(
              pathname.slice("/api/files/".length),
            );
            const filePath = sanitizeFilePath(rawPath);

            if (!filePath) {
              return sendJSON(res, 400, { error: "Invalid file path" });
            }

            const fullPath = path.join(resolvedDir, filePath);

            // GET /api/files/:path — read file
            if (method === "GET") {
              try {
                const content = await fs.readFile(fullPath, "utf-8");
                res.writeHead(200, { "Content-Type": "application/json" });
                res.end(content);
              } catch (err: any) {
                if (err.code === "ENOENT") {
                  return sendJSON(res, 404, { error: "File not found" });
                }
                throw err;
              }
              return;
            }

            // PUT /api/files/:path — save file
            if (method === "PUT") {
              const content = await readBody(req);
              // Ensure parent directory exists (in case of new nested path)
              await fs.mkdir(path.dirname(fullPath), { recursive: true });
              await fs.writeFile(fullPath, content, "utf-8");
              return sendJSON(res, 200, { success: true });
            }

            // DELETE /api/files/:path — delete file
            if (method === "DELETE") {
              try {
                await fs.unlink(fullPath);
                return sendJSON(res, 200, { success: true });
              } catch (err: any) {
                if (err.code === "ENOENT") {
                  return sendJSON(res, 404, { error: "File not found" });
                }
                throw err;
              }
            }
          }

          // Unmatched /api/files route
          return sendJSON(res, 404, { error: "Not found" });
        } catch (err) {
          // eslint-disable-next-line no-console
          console.error("Local files API error:", err);
          return sendJSON(res, 500, { error: "Internal server error" });
        }
      });
    },
  };
}
