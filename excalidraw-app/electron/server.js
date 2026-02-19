const http = require("http");
const fs = require("fs/promises");
const path = require("path");

// --- MIME types for static file serving ---
const MIME_TYPES = {
  ".html": "text/html",
  ".js": "application/javascript",
  ".mjs": "application/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".webmanifest": "application/manifest+json",
  ".webp": "image/webp",
  ".map": "application/json",
};

// --- Path sanitization (adapted from vite-plugin-local-files.ts) ---

function sanitizePath(relativePath) {
  if (!relativePath || path.isAbsolute(relativePath)) {
    return null;
  }

  const normalized = path.normalize(relativePath);

  if (normalized.startsWith("..") || normalized.includes(`${path.sep}..`)) {
    return null;
  }

  const segments = normalized.split(path.sep);
  for (const seg of segments) {
    if (seg === "." || seg === "..") {
      return null;
    }
  }

  return normalized;
}

function sanitizeFilePath(relativePath) {
  const sanitized = sanitizePath(relativePath);
  if (!sanitized || !sanitized.endsWith(".excalidraw")) {
    return null;
  }
  return sanitized;
}

// --- Helpers ---

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf-8")));
    req.on("error", reject);
  });
}

function sendJSON(res, status, data) {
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

// --- API handler ---

async function handleAPI(req, res, filesDir) {
  const url = new URL(req.url, "http://localhost");
  const pathname = url.pathname;
  const method = req.method.toUpperCase();

  // POST /api/dirs — create directory
  if (pathname === "/api/dirs" && method === "POST") {
    const body = JSON.parse(await readBody(req));
    const dirName = (body.path || "").trim();

    if (!dirName) {
      return sendJSON(res, 400, { error: "Path is required" });
    }

    const sanitized = sanitizePath(dirName);
    if (!sanitized) {
      return sendJSON(res, 400, { error: "Invalid directory path" });
    }

    const fullPath = path.join(filesDir, sanitized);
    await fs.mkdir(fullPath, { recursive: true });
    return sendJSON(res, 201, { path: sanitized, success: true });
  }

  // GET /api/files — list files in directory
  if (pathname === "/api/files" && method === "GET") {
    const relDir = url.searchParams.get("path") || "";
    let targetDir = filesDir;

    if (relDir) {
      const sanitized = sanitizePath(relDir);
      if (!sanitized) {
        return sendJSON(res, 400, { error: "Invalid directory path" });
      }
      targetDir = path.join(filesDir, sanitized);
    }

    let entries;
    try {
      entries = await fs.readdir(targetDir, { withFileTypes: true });
    } catch (err) {
      if (err.code === "ENOENT") {
        return sendJSON(res, 404, { error: "Directory not found" });
      }
      throw err;
    }

    const files = [];
    const directories = [];

    for (const entry of entries) {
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

    directories.sort((a, b) => a.name.localeCompare(b.name));
    files.sort((a, b) => b.lastModified - a.lastModified);

    return sendJSON(res, 200, { path: relDir || "", directories, files });
  }

  // POST /api/files — create new file
  if (pathname === "/api/files" && method === "POST") {
    const body = JSON.parse(await readBody(req));
    let name = (body.name || "").trim();
    const subDir = (body.path || "").trim();

    if (!name) {
      return sendJSON(res, 400, { error: "Name is required" });
    }

    if (!name.endsWith(".excalidraw")) {
      name = `${name}.excalidraw`;
    }

    const relFilePath = subDir ? `${subDir}/${name}` : name;
    const sanitized = sanitizeFilePath(relFilePath);
    if (!sanitized) {
      return sendJSON(res, 400, { error: "Invalid filename" });
    }

    const filePath = path.join(filesDir, sanitized);
    await fs.mkdir(path.dirname(filePath), { recursive: true });

    try {
      await fs.access(filePath);
      return sendJSON(res, 409, { error: "File already exists" });
    } catch {
      // File does not exist — good to create
    }

    await fs.writeFile(filePath, EMPTY_FILE_CONTENT, "utf-8");
    return sendJSON(res, 201, { name: sanitized, success: true });
  }

  // Routes with file path: /api/files/:path
  if (pathname.startsWith("/api/files/")) {
    const rawPath = decodeURIComponent(pathname.slice("/api/files/".length));
    const filePath = sanitizeFilePath(rawPath);

    if (!filePath) {
      return sendJSON(res, 400, { error: "Invalid file path" });
    }

    const fullPath = path.join(filesDir, filePath);

    // GET — read file
    if (method === "GET") {
      try {
        const content = await fs.readFile(fullPath, "utf-8");
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(content);
      } catch (err) {
        if (err.code === "ENOENT") {
          return sendJSON(res, 404, { error: "File not found" });
        }
        throw err;
      }
      return;
    }

    // PUT — save file
    if (method === "PUT") {
      const content = await readBody(req);
      await fs.mkdir(path.dirname(fullPath), { recursive: true });
      await fs.writeFile(fullPath, content, "utf-8");
      return sendJSON(res, 200, { success: true });
    }

    // DELETE — delete file
    if (method === "DELETE") {
      try {
        await fs.unlink(fullPath);
        return sendJSON(res, 200, { success: true });
      } catch (err) {
        if (err.code === "ENOENT") {
          return sendJSON(res, 404, { error: "File not found" });
        }
        throw err;
      }
    }
  }

  return sendJSON(res, 404, { error: "Not found" });
}

// --- Static file handler ---

async function serveStatic(req, res, buildDir) {
  const url = new URL(req.url, "http://localhost");
  let filePath = path.join(buildDir, url.pathname);

  try {
    const stat = await fs.stat(filePath);
    if (stat.isDirectory()) {
      filePath = path.join(filePath, "index.html");
    }
  } catch {
    // File not found — serve index.html for SPA routing
    filePath = path.join(buildDir, "index.html");
  }

  try {
    const content = await fs.readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || "application/octet-stream";
    res.writeHead(200, { "Content-Type": contentType });
    res.end(content);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Not found");
  }
}

// --- Start server ---

async function startServer({ filesDir, buildDir }) {
  // Ensure files directory exists
  await fs.mkdir(filesDir, { recursive: true });

  const server = http.createServer(async (req, res) => {
    try {
      // API routes
      if (req.url.startsWith("/api/")) {
        return await handleAPI(req, res, filesDir);
      }

      // Static files
      return await serveStatic(req, res, buildDir);
    } catch (err) {
      console.error("Server error:", err);
      sendJSON(res, 500, { error: "Internal server error" });
    }
  });

  return new Promise((resolve) => {
    // Use port 0 to let the OS pick an available port
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      console.log(`Excalidraw server running on http://127.0.0.1:${port}`);
      console.log(`Files directory: ${filesDir}`);
      resolve(port);
    });
  });
}

module.exports = { startServer };
