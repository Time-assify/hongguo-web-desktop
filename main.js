'use strict';

// 非官方桌面壳 — Electron 主进程
// 把红果短剧官方网页版 https://hongguoduanju.com/ 封装为独立桌面窗口：
// 键盘/鼠标快捷键、手机竖屏模式、窗口置顶、托盘、右键菜单、外链走系统浏览器。
// 本项目与字节跳动 / 红果短剧官方无关；所有内容与商标归其权利人所有。

const { app, BrowserWindow, Menu, Tray, shell, session, screen, clipboard, nativeTheme } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

const APP_NAME = '红果短剧（非官方桌面版）';
const HOME_URL = 'https://hongguoduanju.com/';
// 这些域名下的链接留在应用内打开；其他链接交给系统浏览器
const IN_APP_SUFFIXES = [
  'hongguoduanju.com', 'bytedance.com', 'douyin.com', 'fqnovel.com',
  'snssdk.com', 'toutiao.com', 'ixigua.com',
];
const BG = '#131414';
const PHONE_SIZE = { width: 430, height: 880 };
// 自检模式：窗口不显示、不建托盘（自动化测试用，平时不要设）
const HIDDEN_TEST = process.env.HG_TEST_HIDDEN === '1';

app.setName(APP_NAME);
app.setAppUserModelId('com.hongguoweb.desktop');
app.setPath('userData', path.join(app.getPath('appData'), 'hongguo-web-desktop'));
nativeTheme.themeSource = 'dark';

// 对网站呈现普通 Chrome 的 UA（去掉 Electron / 应用名标识，避免被站点识别/拦截）
{
  let ua = app.userAgentFallback.replace(/ Electron\/[^\s]+/g, '');
  const tokens = new Set([APP_NAME, app.getName(), 'hongguo-web-desktop', 'hongguo-desktop']);
  for (const t of tokens) {
    if (!t) continue;
    const esc = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    ua = ua.replace(new RegExp(` ${esc}/[^\\s]+`, 'g'), '');
  }
  app.userAgentFallback = ua;
}

const STATE_FILE = path.join(app.getPath('userData'), 'window-state.json');

let win = null;
let tray = null;
let phoneMode = false;
let normalBounds = null;
let lastGoodUrl = HOME_URL;
let loadFailures = 0;

// ---------- 工具 ----------

function isHttpUrl(u) {
  return /^https?:\/\//i.test(String(u || ''));
}

function isInAppUrl(u) {
  try {
    const h = new URL(u).hostname.toLowerCase();
    return IN_APP_SUFFIXES.some((s) => h === s || h.endsWith('.' + s));
  } catch {
    return false;
  }
}

function loadState() {
  try {
    const s = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    return s && typeof s === 'object' ? s : {};
  } catch {
    return {};
  }
}

function saveState(patch) {
  const merged = { ...loadState(), ...patch };
  try {
    fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
    fs.writeFileSync(STATE_FILE, JSON.stringify(merged));
  } catch { /* 状态保存失败不影响使用 */ }
}

function validBounds(b) {
  if (!b || ![b.x, b.y, b.width, b.height].every(Number.isFinite)) return false;
  if (b.width < 400 || b.height < 500) return false;
  return screen.getAllDisplays().some(({ workArea: wa }) =>
    b.x < wa.x + wa.width - 120 && b.x + b.width > wa.x + 120 &&
    b.y < wa.y + wa.height - 80 && b.y + b.height > wa.y + 80);
}

function toast(text) {
  if (!win || win.isDestroyed()) return;
  win.webContents
    .executeJavaScript(`(() => {
      let t = document.getElementById('hg-toast');
      if (!t) { t = document.createElement('div'); t.id = 'hg-toast'; document.body.appendChild(t); }
      t.textContent = ${JSON.stringify(text)};
      t.style.cssText = 'position:fixed;left:50%;bottom:36px;transform:translateX(-50%);background:rgba(32,33,36,.94);color:#eee;padding:9px 16px;border-radius:8px;font-size:13px;z-index:2147483647;pointer-events:none;transition:opacity .3s;font-family:Microsoft YaHei UI,Microsoft YaHei,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.4)';
      t.style.opacity = '1';
      clearTimeout(window.__hgToastT);
      window.__hgToastT = setTimeout(() => { t.style.opacity = '0'; }, 1600);
      return true;
    })()`)
    .catch(() => {});
}

// ---------- 导航 ----------

function goBack() {
  const wc = win && win.webContents;
  if (!wc) return;
  const nh = wc.navigationHistory;
  if (nh) { if (nh.canGoBack()) nh.goBack(); }
  else if (wc.canGoBack && wc.canGoBack()) wc.goBack();
}

function goForward() {
  const wc = win && win.webContents;
  if (!wc) return;
  const nh = wc.navigationHistory;
  if (nh) { if (nh.canGoForward()) nh.goForward(); }
  else if (wc.canGoForward && wc.canGoForward()) wc.goForward();
}

function canGoBack() {
  const wc = win && win.webContents;
  if (!wc) return false;
  const nh = wc.navigationHistory;
  return nh ? nh.canGoBack() : !!wc.canGoBack && wc.canGoBack();
}

function canGoForward() {
  const wc = win && win.webContents;
  if (!wc) return false;
  const nh = wc.navigationHistory;
  return nh ? nh.canGoForward() : !!wc.canGoForward && wc.canGoForward();
}

function reloadOrRecover() {
  if (!win) return;
  const wc = win.webContents;
  if (isInAppUrl(wc.getURL())) wc.reload();
  else win.loadURL(lastGoodUrl || HOME_URL);
}

// ---------- 窗口功能 ----------

function toggleAlwaysOnTop() {
  if (!win) return;
  const on = !win.isAlwaysOnTop();
  win.setAlwaysOnTop(on);
  toast(on ? '窗口已置顶（Ctrl+Shift+T 取消）' : '已取消窗口置顶');
}

function togglePhoneMode() {
  if (!win || win.isFullScreen()) return;
  if (!phoneMode) {
    normalBounds = win.isMaximized() ? win.getNormalBounds() : win.getBounds();
    if (win.isMaximized()) win.unmaximize();
    const b = win.getBounds();
    const x = b.x + Math.max(0, Math.round((b.width - PHONE_SIZE.width) / 2));
    const y = Math.max(0, b.y + Math.max(0, Math.round((b.height - PHONE_SIZE.height) / 2)));
    win.setBounds({ x, y, ...PHONE_SIZE });
    phoneMode = true;
    toast('手机竖屏模式（Ctrl+Shift+M 恢复）');
  } else {
    win.setBounds(normalBounds || { width: 1280, height: 800 });
    phoneMode = false;
    toast('已恢复电脑横屏模式');
  }
}

function zoomBy(delta) {
  if (!win) return;
  const wc = win.webContents;
  const z = Math.min(2.5, Math.max(0.5, Math.round((wc.getZoomFactor() + delta) * 100) / 100));
  wc.setZoomFactor(z);
  toast(`缩放 ${Math.round(z * 100)}%（Ctrl+0 重置）`);
}

function showWindow() {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

// ---------- 快捷键处理（返回是否已处理） ----------

function onKeyInput(input) {
  if (!win || win.isDestroyed()) return false;
  if (input.type !== 'keyDown') return false;
  const wc = win.webContents;
  const ctrl = input.control || input.meta;
  const { key, code, shift, alt } = input;

  if (key === 'F11') { win.setFullScreen(!win.isFullScreen()); return true; }
  if (key === 'F5' || (ctrl && !shift && code === 'KeyR')) { reloadOrRecover(); return true; }
  if (ctrl && shift && code === 'KeyR') { wc.reloadIgnoringCache(); return true; }
  if (key === 'F12' || (ctrl && shift && code === 'KeyI')) { wc.toggleDevTools(); return true; }
  if (alt && (key === 'Left' || code === 'ArrowLeft')) { goBack(); return true; }
  if (alt && (key === 'Right' || code === 'ArrowRight')) { goForward(); return true; }
  if (ctrl && shift && code === 'KeyM') { togglePhoneMode(); return true; }
  if (ctrl && shift && code === 'KeyT') { toggleAlwaysOnTop(); return true; }
  if (ctrl && (code === 'Equal' || code === 'NumpadAdd')) { zoomBy(0.1); return true; }
  if (ctrl && (code === 'Minus' || code === 'NumpadSubtract')) { zoomBy(-0.1); return true; }
  if (ctrl && (code === 'Digit0' || code === 'Numpad0')) { wc.setZoomFactor(1); toast('缩放已重置（100%）'); return true; }
  return false;
}

// 自检模式（HG_SELFTEST=1，配合 HG_TEST_HIDDEN=1）：直接调用快捷键处理函数验证效果。
// CDP 注入的按键不会触发 before-input-event，所以用这个办法在隐藏窗口下自测。
function runSelfTest() {
  const mk = (over) => ({ type: 'keyDown', key: '', code: '', control: false, shift: false, alt: false, meta: false, ...over });
  const cases = [
    ['phone', mk({ control: true, shift: true, code: 'KeyM', key: 'M' })],
    ['phone-back', mk({ control: true, shift: true, code: 'KeyM', key: 'M' })],
    ['ontop', mk({ control: true, shift: true, code: 'KeyT', key: 'T' })],
    ['ontop-back', mk({ control: true, shift: true, code: 'KeyT', key: 'T' })],
    ['zoom-in', mk({ control: true, code: 'Equal', key: '=' })],
    ['zoom-reset', mk({ control: true, code: 'Digit0', key: '0' })],
    ['fs', mk({ key: 'F11', code: 'F11' })],
    ['fs-back', mk({ key: 'F11', code: 'F11' })],
  ];
  let i = 0;
  const timer = setInterval(() => {
    if (!win || win.isDestroyed()) { clearInterval(timer); return; }
    if (i >= cases.length) {
      clearInterval(timer);
      console.log('[hg] selftest done');
      return;
    }
    const [name, input] = cases[i++];
    const handled = onKeyInput(input);
    console.log(`[hg] selftest ${name} handled=${handled} bounds=${JSON.stringify(win.getBounds())} fs=${win.isFullScreen()} top=${win.isAlwaysOnTop()} zoom=${win.webContents.getZoomFactor().toFixed(2)}`);
  }, 1500);
}

// ---------- 主窗口 ----------

function createWindow() {
  const st = loadState();
  const startBounds = validBounds(st.bounds) ? st.bounds : { width: 1280, height: 800 };

  win = new BrowserWindow({
    ...startBounds,
    minWidth: 400,
    minHeight: 520,
    show: false,
    backgroundColor: BG,
    title: APP_NAME,
    icon: path.join(__dirname, 'icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      autoplayPolicy: 'no-user-gesture-required',
      backgroundThrottling: false,
    },
  });

  if (st.maximized) win.maximize();

  if (!HIDDEN_TEST) {
    win.once('ready-to-show', () => win.show());
    // 万一 ready-to-show 没触发（加载失败等），别让窗口永远藏着
    setTimeout(() => {
      if (win && !win.isDestroyed() && !win.isVisible()) win.show();
    }, 6000);
  }

  const wc = win.webContents;

  if (process.env.HG_DEBUG) {
    wc.on('console-message', (...args) => {
      const details = args[1];
      const msg = typeof details === 'string' ? args[2] : (details && details.message) || '';
      if (/web-desktop|blocked/i.test(msg)) console.log('[hg] console:', String(msg).slice(0, 200));
    });
  }

  // 标题栏固定显示应用名，不让页面标题把它改成长串 SEO 文案
  win.on('page-title-updated', (e) => {
    e.preventDefault();
    win.setTitle(APP_NAME);
  });

  if (process.env.HG_DEBUG) {
    win.on('close', () => console.log('[hg] window close event'));
    win.on('resize', () => console.log('[hg] resize', JSON.stringify(win.getBounds()), 'max=', win.isMaximized(), 'fs=', win.isFullScreen()));
    win.on('maximize', () => console.log('[hg] maximize', JSON.stringify(win.getBounds())));
    win.on('unmaximize', () => console.log('[hg] unmaximize', JSON.stringify(win.getBounds())));
    win.on('enter-full-screen', () => console.log('[hg] enter-full-screen', JSON.stringify(win.getBounds())));
    win.on('leave-full-screen', () => console.log('[hg] leave-full-screen', JSON.stringify(win.getBounds())));
  }

  // ---- 导航策略：站内留应用内，站外走系统浏览器 ----
  wc.setWindowOpenHandler(({ url }) => {
    if (isHttpUrl(url)) {
      if (isInAppUrl(url)) win.loadURL(url);
      else shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
  });

  wc.on('will-navigate', (event, url) => {
    if (isHttpUrl(url)) {
      if (!isInAppUrl(url)) {
        event.preventDefault();
        shell.openExternal(url).catch(() => {});
      }
    } else {
      event.preventDefault();
      if (/^mailto:/i.test(url)) shell.openExternal(url).catch(() => {});
    }
  });

  wc.on('will-redirect', (event, url) => {
    if (isHttpUrl(url) && !isInAppUrl(url)) {
      event.preventDefault();
      shell.openExternal(url).catch(() => {});
    }
  });

  // ---- 记住最后页面 / 加载失败自动重试 ----
  const remember = (url) => {
    if (isInAppUrl(url)) { lastGoodUrl = url; loadFailures = 0; }
  };
  wc.on('did-navigate', (event, url) => remember(url));
  wc.on('did-navigate-in-page', (event, url, isMainFrame) => { if (isMainFrame) remember(url); });

  wc.on('did-fail-load', (event, code, desc, validatedURL, isMainFrame) => {
    if (!isMainFrame || code === -3) return; // -3 = ERR_ABORTED（被新导航取代）
    loadFailures += 1;
    if (loadFailures <= 2) {
      setTimeout(() => {
        if (win && !win.isDestroyed()) win.loadURL(lastGoodUrl || HOME_URL);
      }, 2000);
    } else {
      toast('网络连接失败，请检查网络后按 F5 重试');
    }
  });

  // ---- 快捷键 ----
  wc.on('before-input-event', (event, input) => {
    if (onKeyInput(input)) event.preventDefault();
  });

  // 鼠标侧键（后退/前进）
  win.on('app-command', (e, cmd) => {
    if (cmd === 'browser-backward') goBack();
    else if (cmd === 'browser-forward') goForward();
  });

  // ---- 右键菜单 ----
  wc.on('context-menu', (event, params) => {
    const items = [];
    if (params.isEditable) {
      items.push(
        { label: '撤销', enabled: params.editFlags.canUndo, click: () => wc.undo() },
        { type: 'separator' },
        { label: '剪切', enabled: params.editFlags.canCut, click: () => wc.cut() },
        { label: '复制', enabled: params.editFlags.canCopy, click: () => wc.copy() },
        { label: '粘贴', enabled: params.editFlags.canPaste, click: () => wc.paste() },
        { label: '全选', enabled: params.editFlags.canSelectAll, click: () => wc.selectAll() },
      );
    } else if (params.selectionText && params.selectionText.trim()) {
      items.push({ label: '复制', role: 'copy' });
    }
    if (params.linkURL && isHttpUrl(params.linkURL)) {
      if (items.length) items.push({ type: 'separator' });
      items.push({ label: '复制链接地址', click: () => clipboard.writeText(params.linkURL) });
      items.push({ label: '在浏览器中打开', click: () => shell.openExternal(params.linkURL).catch(() => {}) });
    }
    if (items.length) items.push({ type: 'separator' });
    items.push(
      { label: '后退', enabled: canGoBack(), click: goBack },
      { label: '前进', enabled: canGoForward(), click: goForward },
      { label: '刷新', click: reloadOrRecover },
      { label: '全屏（F11）', click: () => win.setFullScreen(!win.isFullScreen()) },
    );
    Menu.buildFromTemplate(items).popup({ window: win });
  });

  // ---- 关闭时保存窗口状态与最后页面 ----
  win.on('close', () => {
    const patch = {};
    if (phoneMode) {
      patch.bounds = normalBounds || loadState().bounds;
      patch.maximized = false;
    } else if (!win.isFullScreen()) {
      patch.bounds = win.isMaximized() ? win.getNormalBounds() : win.getBounds();
      patch.maximized = win.isMaximized();
    }
    const url = wc.getURL();
    if (isInAppUrl(url)) patch.lastUrl = url;
    saveState(patch);
  });

  win.on('closed', () => { win = null; });

  // ---- 开始加载 ----
  const startUrl = (typeof st.lastUrl === 'string' && isInAppUrl(st.lastUrl)) ? st.lastUrl : HOME_URL;
  lastGoodUrl = startUrl;
  win.loadURL(startUrl);
}

// ---------- 托盘 ----------

function createTray() {
  try {
    tray = new Tray(path.join(__dirname, 'icon.ico'));
    tray.setToolTip(APP_NAME);
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: '显示窗口', click: showWindow },
      { label: '切换窗口置顶', click: toggleAlwaysOnTop },
      { type: 'separator' },
      { label: '退出', click: () => app.quit() },
    ]));
    tray.on('click', showWindow);
    tray.on('double-click', showWindow);
  } catch {
    // 托盘是锦上添花，失败不影响主功能
  }
}

// ---------- 应用生命周期 ----------

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showWindow());

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);

    // 权限：只放行复制等必要能力，其余（摄像头/定位/通知…）一律拒绝
    const okPerms = new Set(['clipboard-sanitized-write']);
    session.defaultSession.setPermissionRequestHandler((wc, permission, cb) => cb(okPerms.has(permission)));
    session.defaultSession.setPermissionCheckHandler((wc, permission) => okPerms.has(permission));

    // 下载类链接交给系统浏览器处理（应用本身不落盘）
    session.defaultSession.on('will-download', (event, item) => {
      event.preventDefault();
      try { const u = item.getURL(); if (isHttpUrl(u)) shell.openExternal(u).catch(() => {}); } catch { /* ignore */ }
    });

    createWindow();
    if (!HIDDEN_TEST) createTray();
    if (process.env.HG_SELFTEST === '1') setTimeout(runSelfTest, 5000);

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.env.HG_DEBUG) console.log('[hg] window-all-closed -> quit');
    app.quit();
  });
}
