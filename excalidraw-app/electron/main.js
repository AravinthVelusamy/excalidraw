const { app, BrowserWindow } = require("electron");
const path = require("path");
const os = require("os");
const { startServer } = require("./server");

const isDev = process.env.NODE_ENV === "development";
const DEV_SERVER_URL = `http://localhost:${process.env.VITE_PORT || 3001}`;

// Default files directory: ~/Downloads/ExcalidrawFiles
const filesDir =
  process.env.EXCALIDRAW_FILES_DIR ||
  path.join(os.homedir(), "Downloads", "ExcalidrawFiles");

let mainWindow;

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    title: "Excalidraw",
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  // Remove default menu bar
  mainWindow.setMenuBarVisibility(false);

  if (isDev) {
    mainWindow.loadURL(DEV_SERVER_URL);
    mainWindow.webContents.openDevTools();
  } else {
    const buildDir = path.join(__dirname, "..", "build");
    const port = await startServer({ filesDir, buildDir });
    mainWindow.loadURL(`http://localhost:${port}`);
  }

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

app.whenReady().then(createWindow);

app.on("window-all-closed", () => {
  app.quit();
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});
