import { useEffect, useState } from "react";

import { FileBrowser } from "./components/FileBrowser";
import { LocalFileEditor } from "./LocalFileEditor";

function getFileFromHash(): string | null {
  const match = window.location.hash.match(/^#file=(.+)$/);
  return match ? decodeURIComponent(match[1]) : null;
}

export const LocalFileApp = () => {
  const [currentFile, setCurrentFile] = useState<string | null>(
    getFileFromHash,
  );

  useEffect(() => {
    const onHashChange = () => {
      setCurrentFile(getFileFromHash());
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  if (!currentFile) {
    return (
      <FileBrowser
        onFileSelect={(name) => {
          window.location.hash = `file=${encodeURIComponent(name)}`;
        }}
      />
    );
  }

  return <LocalFileEditor key={currentFile} filename={currentFile} />;
};
