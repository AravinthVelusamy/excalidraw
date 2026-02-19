import { useCallback, useEffect, useRef, useState } from "react";

import {
  listLocalFiles,
  createLocalFile,
  deleteLocalFile,
  createLocalDir,
} from "../data/LocalFilesAPI";

import "./FileBrowser.scss";

import type { LocalFileInfo, LocalDirInfo } from "../data/LocalFilesAPI";

function formatDate(timestamp: number): string {
  return new Date(timestamp).toLocaleString();
}

function formatSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

type CreateMode = null | "file" | "folder";

export const FileBrowser = ({
  onFileSelect,
}: {
  onFileSelect: (filePath: string) => void;
}) => {
  const [currentPath, setCurrentPath] = useState("");
  const [files, setFiles] = useState<LocalFileInfo[]>([]);
  const [directories, setDirectories] = useState<LocalDirInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [createMode, setCreateMode] = useState<CreateMode>(null);
  const [createName, setCreateName] = useState("");
  const [creating, setCreating] = useState(false);
  const createInputRef = useRef<HTMLInputElement>(null);

  const fetchFiles = useCallback(async (dirPath: string) => {
    try {
      setError(null);
      setLoading(true);
      const result = await listLocalFiles(dirPath || undefined);
      setFiles(result.files);
      setDirectories(result.directories);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load files");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchFiles(currentPath);
  }, [fetchFiles, currentPath]);

  // Focus the input when create mode changes
  useEffect(() => {
    if (createMode) {
      // Small delay to let the DOM render
      requestAnimationFrame(() => createInputRef.current?.focus());
    }
  }, [createMode]);

  const toggleCreateMode = (mode: CreateMode) => {
    if (createMode === mode) {
      setCreateMode(null);
      setCreateName("");
    } else {
      setCreateMode(mode);
      setCreateName("");
    }
  };

  const handleCreate = async () => {
    const name = createName.trim();
    if (!name) {
      return;
    }

    setCreating(true);
    setError(null);
    try {
      if (createMode === "file") {
        const result = await createLocalFile(name, currentPath || undefined);
        setCreateName("");
        setCreateMode(null);
        onFileSelect(result.name);
      } else if (createMode === "folder") {
        const fullPath = currentPath ? `${currentPath}/${name}` : name;
        await createLocalDir(fullPath);
        setCreateName("");
        setCreateMode(null);
        await fetchFiles(currentPath);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : `Failed to create ${createMode}`,
      );
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (filename: string) => {
    const fullPath = currentPath ? `${currentPath}/${filename}` : filename;
    if (!window.confirm(`Delete "${fullPath}"?`)) {
      return;
    }

    try {
      await deleteLocalFile(fullPath);
      await fetchFiles(currentPath);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete file");
    }
  };

  const navigateToDir = (dirName: string) => {
    setCurrentPath(currentPath ? `${currentPath}/${dirName}` : dirName);
    setCreateMode(null);
    setCreateName("");
  };

  const navigateUp = () => {
    const parts = currentPath.split("/");
    parts.pop();
    setCurrentPath(parts.join("/"));
  };

  const navigateToBreadcrumb = (index: number) => {
    if (index < 0) {
      setCurrentPath("");
    } else {
      const parts = currentPath.split("/");
      setCurrentPath(parts.slice(0, index + 1).join("/"));
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      handleCreate();
    } else if (e.key === "Escape") {
      setCreateMode(null);
      setCreateName("");
    }
  };

  const breadcrumbParts = currentPath ? currentPath.split("/") : [];
  const isEmpty = files.length === 0 && directories.length === 0;

  return (
    <div className="file-browser excalidraw-app">
      {/* Header — just the title */}
      <div className="file-browser__header">
        <h1>Excalidraw — Local Files</h1>
      </div>

      {/* Toolbar: breadcrumb + actions */}
      <div className="file-browser__toolbar">
        <div className="file-browser__breadcrumb">
          <button
            className="file-browser__breadcrumb-item"
            onClick={() => navigateToBreadcrumb(-1)}
          >
            Home
          </button>
          {breadcrumbParts.map((part, i) => (
            <span key={i}>
              <span className="file-browser__breadcrumb-sep">/</span>
              <button
                className="file-browser__breadcrumb-item"
                onClick={() => navigateToBreadcrumb(i)}
              >
                {part}
              </button>
            </span>
          ))}
        </div>
        <div className="file-browser__toolbar-actions">
          <button
            className={`file-browser__action-btn ${
              createMode === "file" ? "file-browser__action-btn--active" : ""
            }`}
            onClick={() => toggleCreateMode("file")}
          >
            + New File
          </button>
          <button
            className={`file-browser__action-btn ${
              createMode === "folder" ? "file-browser__action-btn--active" : ""
            }`}
            onClick={() => toggleCreateMode("folder")}
          >
            + New Folder
          </button>
        </div>
      </div>

      {/* Inline create input — appears below toolbar */}
      {createMode && (
        <div className="file-browser__create-bar">
          <span className="file-browser__create-label">
            {createMode === "file" ? "File name:" : "Folder name:"}
          </span>
          <input
            ref={createInputRef}
            type="text"
            className="file-browser__create-input"
            placeholder={createMode === "file" ? "my-diagram" : "project-name"}
            value={createName}
            onChange={(e) => setCreateName(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={creating}
          />
          <button
            className="file-browser__create-btn"
            onClick={handleCreate}
            disabled={creating || !createName.trim()}
          >
            {creating
              ? "Creating..."
              : createMode === "file"
              ? "Create File"
              : "Create Folder"}
          </button>
          <button
            className="file-browser__create-cancel"
            onClick={() => {
              setCreateMode(null);
              setCreateName("");
            }}
          >
            Cancel
          </button>
        </div>
      )}

      {error && <div className="file-browser__error">{error}</div>}

      {/* File list */}
      <div className="file-browser__list">
        {loading ? (
          <div className="file-browser__loading">Loading...</div>
        ) : isEmpty && !currentPath ? (
          <div className="file-browser__empty">
            <p>No files yet</p>
            <p>Click "+ New File" or "+ New Folder" above to get started</p>
          </div>
        ) : (
          <>
            {/* Parent directory link */}
            {currentPath && (
              <div className="file-browser__item" onClick={navigateUp}>
                <span className="file-browser__item-icon">..</span>
                <span className="file-browser__item-name">
                  Parent directory
                </span>
              </div>
            )}

            {/* Directories */}
            {directories.map((dir) => (
              <div
                key={`dir-${dir.name}`}
                className="file-browser__item file-browser__item--dir"
                onClick={() => navigateToDir(dir.name)}
              >
                <span className="file-browser__item-icon">
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                    <path
                      d="M1.5 2.5h5l1.5 1.5h6.5v9.5h-13z"
                      stroke="currentColor"
                      strokeWidth="1.2"
                      fill="none"
                    />
                  </svg>
                </span>
                <span className="file-browser__item-name">{dir.name}</span>
                <span className="file-browser__item-meta">
                  {formatDate(dir.lastModified)}
                </span>
              </div>
            ))}

            {/* Files */}
            {files.map((file) => {
              const fullPath = currentPath
                ? `${currentPath}/${file.name}`
                : file.name;
              return (
                <div
                  key={`file-${file.name}`}
                  className="file-browser__item"
                  onClick={() => onFileSelect(fullPath)}
                >
                  <span className="file-browser__item-icon">
                    <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                      <path
                        d="M3.5 1.5h6l3 3v10h-9z"
                        stroke="currentColor"
                        strokeWidth="1.2"
                        fill="none"
                      />
                    </svg>
                  </span>
                  <span className="file-browser__item-name">{file.name}</span>
                  <span className="file-browser__item-meta">
                    {formatSize(file.size)}
                  </span>
                  <span className="file-browser__item-meta">
                    {formatDate(file.lastModified)}
                  </span>
                  <button
                    className="file-browser__item-delete"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDelete(file.name);
                    }}
                  >
                    Delete
                  </button>
                </div>
              );
            })}

            {/* Empty subfolder message */}
            {isEmpty && currentPath && (
              <div className="file-browser__empty">
                <p>This folder is empty</p>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
