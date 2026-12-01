const { app, BrowserWindow, ipcMain, Tray, nativeImage, Menu, desktopCapturer, session } = require("electron");
const { spawn, spawnSync } = require("child_process");
const path = require("path");
const http = require("http");
const { launchConfig, identify } = require("./launch-config.cjs");

// Loopback and port 3030 unless ATHENA_HOST / ATHENA_PORT say otherwise.
const CONFIG = launchConfig();
// A separate profile folder, so a second copy (for example a test copy) does not share
// the owner's window state, cache and saved conversations. Must be set before "ready".
if (process.env.ATHENA_USER_DATA) app.setPath("userData", process.env.ATHENA_USER_DATA);
const HOME = CONFIG.home;
const ROOT = path.join(__dirname, "..");
let child = null;
let tray = null;
let pendingSourceId = "";

function allowCapture() {
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(permission === "media" || permission === "display-capture");
  });
  ses.setDisplayMediaRequestHandler(async (_request, callback) => {
    try {
      for (let i = 0; i < 20 && !pendingSourceId; i += 1) {
        await new Promise((done) => setTimeout(done, 50));
      }
      const sources = await desktopCapturer.getSources({ types: ["screen", "window"] });
      const chosen = sources.find((item) => item.id === pendingSourceId);
      pendingSourceId = "";
      if (!chosen) {
        callback(null);
        return;
      }
      callback({ video: chosen });
    } catch {
      pendingSourceId = "";
      callback(null);
    }
  });
  ipcMain.handle("athena-screens", async () => {
    const sources = await desktopCapturer.getSources({
      types: ["screen", "window"],
      thumbnailSize: { width: 0, height: 0 },
    });
    return sources.map((item) => ({ id: item.id, name: item.name }));
  });
  ipcMain.handle("athena-choose-screen", (_event, id) => {
    pendingSourceId = String(id || "");
    return true;
  });
}

/**
 * What is on our port: "athena", "other" (some other program), or "down".
 * A port that merely answers is not enough — another app on the same port
 * would otherwise be loaded inside Athena's window.
 */
function probe() {
  return new Promise((resolve) => {
    const req = http.get(`${CONFIG.origin}/api/status`, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => {
        if (body.length < 20000) body += chunk;
      });
      res.on("end", () => resolve(identify(res.statusCode, body)));
    });
    req.on("error", () => resolve("down"));
    req.setTimeout(8000, () => {
      req.destroy();
      resolve("down");
    });
  });
}

async function ensureServer() {
  for (let i = 0; i < 4; i += 1) {
    const seen = await probe();
    if (seen !== "down") return seen;
  }
  try {
    // Start scripts/serve.cjs with this Node, not `npx next dev`: the server
    // then sits behind the loopback Host guard (serve.cjs covers Next's own
    // development endpoints), and nothing is fetched from the npm registry.
    child = spawn(process.execPath, [path.join(ROOT, "scripts", "serve.cjs"), "dev"], {
      cwd: ROOT,
      // Same as scripts/serve.cjs: Next's anonymous usage telemetry stays off unless the owner turns it on.
      env: { ...process.env, NEXT_TELEMETRY_DISABLED: process.env.NEXT_TELEMETRY_DISABLED ?? "1" },
      stdio: "ignore",
      windowsHide: true,
    });
  } catch {
    return "down";
  }
  // A real Windows 11 machine needed 14 s from spawn to a first answer; a slower first compile can take longer.
  for (let i = 0; i < 120; i += 1) {
    await new Promise((done) => setTimeout(done, 500));
    if ((await probe()) === "athena") return "athena";
  }
  return "down";
}

/** Shown instead of the app when the port belongs to something else. */
function busyPage() {
  const html = `<meta charset="utf-8"><body style="font:15px/1.6 system-ui;padding:40px;background:#f3f2ef;color:#1c1b19">
<h3>端口 ${CONFIG.port} 上跑的不是 Athena</h3>
<p>另一个程序占着这个端口，所以没有把它显示在这里。</p>
<p>换一个端口再启动：在 Athena 文件夹的 <code>.env</code> 里加一行 <code>ATHENA_PORT=3777</code>（也可以设置同名环境变量），然后重新运行 <code>npm run bot</code>。</p></body>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

function createWindow(server) {
  const win = new BrowserWindow({
    width: 1080,
    height: 760,
    minWidth: 760,
    minHeight: 560,
    frame: true,
    transparent: false,
    backgroundColor: "#f3f2ef",
    title: "Athena",
    autoHideMenuBar: true,
    alwaysOnTop: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.loadURL(server === "other" ? busyPage() : HOME);
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  return win;
}

function makeTray(win) {
  const image = nativeImage.createFromDataURL(
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAMUlEQVR4nGNgGAWjYBSMglEwCkbBKBicYPzz/z8DIcD4n4GBgYGJgYHhP8P/UQ0jYBQAAPqkAxH0n2cSAAAAAElFTkSuQmCC",
  );
  tray = new Tray(image);
  tray.setToolTip("Athena");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "打开 Athena", click: () => win.show() },
      { label: "退出", click: () => app.quit() },
    ]),
  );
  tray.on("click", () => win.show());
}

app.whenReady().then(async () => {
  allowCapture();
  let server = "down";
  try {
    server = await ensureServer();
  } catch {
    // The window still opens. The page server may already be running.
  }
  const win = createWindow(server);
  makeTray(win);
  ipcMain.on("athena-close", () => win.hide());
});

/**
 * Stop the server this window started (never one it found already running).
 * On Windows the server runs as cmd.exe → npx → node → node, and killing the
 * shell alone left the server listening after the window closed; this was
 * seen on a real Windows 11 machine. taskkill /T stops the whole tree.
 */
function stopServer() {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true });
  } else {
    child.kill();
  }
}

app.on("window-all-closed", () => app.quit());
app.on("before-quit", stopServer);
