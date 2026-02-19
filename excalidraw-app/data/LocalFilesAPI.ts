export interface LocalFileInfo {
  name: string;
  lastModified: number;
  size: number;
}

export interface LocalDirInfo {
  name: string;
  lastModified: number;
}

export interface LocalDirListing {
  path: string;
  directories: LocalDirInfo[];
  files: LocalFileInfo[];
}

/**
 * Encode a file path for use in URL, encoding each segment separately
 * so slashes are preserved as path separators.
 */
function encodeFilePath(filePath: string): string {
  return filePath
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
}

export async function listLocalFiles(
  dirPath?: string,
): Promise<LocalDirListing> {
  const params = dirPath ? `?path=${encodeURIComponent(dirPath)}` : "";
  const res = await fetch(`/api/files${params}`);
  if (!res.ok) {
    throw new Error("Failed to list files");
  }
  return res.json();
}

export async function readLocalFile(
  filePath: string,
): Promise<Record<string, any>> {
  const res = await fetch(`/api/files/${encodeFilePath(filePath)}`);
  if (!res.ok) {
    throw new Error(`Failed to read file: ${filePath}`);
  }
  return res.json();
}

export async function saveLocalFile(
  filePath: string,
  content: string,
): Promise<void> {
  const res = await fetch(`/api/files/${encodeFilePath(filePath)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: content,
  });
  if (!res.ok) {
    throw new Error(`Failed to save file: ${filePath}`);
  }
}

export async function createLocalFile(
  name: string,
  dirPath?: string,
): Promise<{ name: string }> {
  const res = await fetch("/api/files", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, path: dirPath || "" }),
  });
  if (!res.ok) {
    if (res.status === 409) {
      throw new Error("File already exists");
    }
    throw new Error("Failed to create file");
  }
  return res.json();
}

export async function deleteLocalFile(filePath: string): Promise<void> {
  const res = await fetch(`/api/files/${encodeFilePath(filePath)}`, {
    method: "DELETE",
  });
  if (!res.ok) {
    throw new Error(`Failed to delete file: ${filePath}`);
  }
}

export async function createLocalDir(dirPath: string): Promise<void> {
  const res = await fetch("/api/dirs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path: dirPath }),
  });
  if (!res.ok) {
    throw new Error("Failed to create directory");
  }
}
