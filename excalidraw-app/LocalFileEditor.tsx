import { useCallback, useEffect, useRef, useState } from "react";

import { Excalidraw, MainMenu } from "@excalidraw/excalidraw/index";
import {
  restoreAppState,
  restoreElements,
} from "@excalidraw/excalidraw/data/restore";
import { serializeAsJSON } from "@excalidraw/excalidraw/data/json";
import { debounce, resolvablePromise } from "@excalidraw/common";
import { useCallbackRefState } from "@excalidraw/excalidraw/hooks/useCallbackRefState";
import { useHandleLibrary } from "@excalidraw/excalidraw/data/library";

import type {
  ExcalidrawImperativeAPI,
  AppState,
  BinaryFiles,
  ExcalidrawInitialDataState,
} from "@excalidraw/excalidraw/types";
import type { OrderedExcalidrawElement } from "@excalidraw/element/types";
import type { ResolvablePromise } from "@excalidraw/common/utils";

import { readLocalFile, saveLocalFile } from "./data/LocalFilesAPI";
import { useHandleAppTheme } from "./useHandleAppTheme";
import { useAppLangCode } from "./app-language/language-state";
import { SAVE_TO_LOCAL_STORAGE_TIMEOUT } from "./app_constants";
import {
  LibraryIndexedDBAdapter,
  LibraryLocalStorageMigrationAdapter,
} from "./data/LocalData";

type SaveStatus = "saved" | "saving" | "error";

export const LocalFileEditor = ({ filename }: { filename: string }) => {
  const { editorTheme, appTheme, setAppTheme } = useHandleAppTheme();
  const [langCode] = useAppLangCode();
  const [excalidrawAPI, excalidrawRefCallback] =
    useCallbackRefState<ExcalidrawImperativeAPI>();
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("saved");
  const [loadError, setLoadError] = useState<string | null>(null);

  const initialDataRef = useRef<{
    promise: ResolvablePromise<ExcalidrawInitialDataState | null>;
  }>({ promise: resolvablePromise() });

  // Load file on mount
  useEffect(() => {
    readLocalFile(filename)
      .then((data) => {
        const elements = restoreElements(data.elements, null, {
          repairBindings: true,
        });
        const appState = restoreAppState(data.appState, null);
        initialDataRef.current.promise.resolve({
          elements,
          appState: {
            ...appState,
            name: filename.replace(/\.excalidraw$/, ""),
          },
          files: data.files || {},
        });
      })
      .catch((err) => {
        console.error("Failed to load file:", err);
        setLoadError(
          err instanceof Error ? err.message : "Failed to load file",
        );
        initialDataRef.current.promise.resolve(null);
      });
  }, [filename]);

  // Debounced save function
  const debouncedSaveRef = useRef(
    debounce(
      async (
        elements: readonly OrderedExcalidrawElement[],
        appState: AppState,
        files: BinaryFiles,
      ) => {
        setSaveStatus("saving");
        try {
          const json = serializeAsJSON(elements, appState, files, "local");
          await saveLocalFile(filename, json);
          setSaveStatus("saved");
        } catch (err) {
          console.error("Failed to save:", err);
          setSaveStatus("error");
        }
      },
      SAVE_TO_LOCAL_STORAGE_TIMEOUT,
    ),
  );

  // Library support
  useHandleLibrary({
    excalidrawAPI,
    adapter: LibraryIndexedDBAdapter,
    migrationAdapter: LibraryLocalStorageMigrationAdapter,
  });

  const onChange = useCallback(
    (
      elements: readonly OrderedExcalidrawElement[],
      appState: AppState,
      files: BinaryFiles,
    ) => {
      debouncedSaveRef.current(elements, appState, files);
    },
    [],
  );

  const goBack = useCallback(() => {
    window.location.hash = "";
  }, []);

  if (loadError) {
    return (
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          height: "100vh",
          gap: "1rem",
          fontFamily: "Assistant, system-ui, sans-serif",
        }}
      >
        <p>Failed to load "{filename}"</p>
        <p style={{ opacity: 0.6 }}>{loadError}</p>
        <button
          onClick={goBack}
          style={{
            padding: "0.5rem 1rem",
            borderRadius: "0.5rem",
            border: "1px solid #ccc",
            cursor: "pointer",
          }}
        >
          Back to files
        </button>
      </div>
    );
  }

  return (
    <div style={{ height: "100vh" }} className="excalidraw-app">
      <Excalidraw
        excalidrawAPI={excalidrawRefCallback}
        onChange={onChange}
        initialData={initialDataRef.current.promise}
        langCode={langCode}
        theme={editorTheme}
        autoFocus={true}
        handleKeyboardGlobally={true}
        renderTopRightUI={() => (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "0.75rem",
            }}
          >
            <button
              onClick={goBack}
              style={{
                padding: "0.4rem 0.75rem",
                borderRadius: "0.375rem",
                border: "1px solid var(--dialog-border-color)",
                background: "var(--island-bg-color)",
                color: "var(--text-primary-color)",
                fontSize: "0.8rem",
                cursor: "pointer",
                fontFamily: "inherit",
              }}
            >
              Back to files
            </button>
            <span
              style={{
                fontSize: "0.75rem",
                opacity: 0.6,
                color:
                  saveStatus === "error"
                    ? "#e74c3c"
                    : "var(--text-primary-color)",
              }}
            >
              {saveStatus === "saving"
                ? "Saving..."
                : saveStatus === "error"
                ? "Save error"
                : "Saved"}
            </span>
          </div>
        )}
      >
        <MainMenu>
          <MainMenu.DefaultItems.LoadScene />
          <MainMenu.DefaultItems.SaveToActiveFile />
          <MainMenu.DefaultItems.Export />
          <MainMenu.DefaultItems.SaveAsImage />
          <MainMenu.DefaultItems.Help />
          <MainMenu.DefaultItems.ClearCanvas />
          <MainMenu.Separator />
          <MainMenu.DefaultItems.ToggleTheme
            allowSystemTheme
            theme={appTheme}
            onSelect={setAppTheme}
          />
          <MainMenu.DefaultItems.ChangeCanvasBackground />
        </MainMenu>
      </Excalidraw>
    </div>
  );
};
