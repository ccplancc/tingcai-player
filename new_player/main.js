const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const https = require('https');
const http = require('http');
const zlib = require('zlib');
const { spawn } = require('child_process');
const { loadMusicMetadata } = require('music-metadata');
const crypto = require('crypto');
const os = require('os');
app.commandLine.appendSwitch('lang', 'zh-CN');
// CPU 独占配套：禁止 Chromium 在后台/最小化时降频节流音频线程
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');

// 从旧版「云享畅听」迁移曲库、标签、歌词与封面缓存到「听彩」
const USERDATA = process.env.TINGCAI_DEV_DATA || path.join(app.getPath('appData'), '听彩');
const OLD_USERDATA = path.join(app.getPath('appData'), '云享畅听');
if (!fs.existsSync(path.join(USERDATA, 'tingcai', 'store.json')) &&
    fs.existsSync(path.join(OLD_USERDATA, 'yunx', 'store.json'))) {
  try {
    fs.mkdirSync(path.join(USERDATA, 'tingcai'), { recursive: true });
    fs.cpSync(path.join(OLD_USERDATA, 'yunx'), path.join(USERDATA, 'tingcai'), { recursive: true });
  } catch (e) {}
}
app.setPath('userData', USERDATA);
let mmPromise = null;
function mm() {
  if (!mmPromise) mmPromise = loadMusicMetadata();
  return mmPromise;
}

const MEANINGLESS = /^(kuwo|kugou|kugou music|unknown|未知|未知歌手|未知专辑|untitled)$/i;
function meaningful(v) {
  const s = String(v == null ? '' : v).trim();
  if (!s || MEANINGLESS.test(s) || s.indexOf('\uFFFD') >= 0) return '';
  return s;
}
function deriveFromName(file) {
  let base = path.basename(file, path.extname(file)).trim();
  base = base.replace(/^\d{1,3}\s*[-._、]?\s*/, '').trim() || base;
  const m = /^(.+?)\s*[-—–]\s*(.+)$/.exec(base);
  let artist = '', title = base;
  if (m) {
    // 本地曲库统一按「歌手-歌名」命名
    artist = m[1].trim().replace(/[&、，,+]/g, '、').replace(/\s*、\s*/g, '、');
    title = m[2].trim();
  }
  return { artist, title };
}

// 标签缺失或乱码时，从父目录名推断歌手（如 K:\单曲\程响\xxx.mp3）
function guessArtistFromPath(file) {
  const bad = /(DTS|CD\d|WAV|CUE|母带|合集|精选|发烧|经典|珍藏|纪念|无损|豪华|原音|监听|\[|\]|《|》|^\d+$)/i;
  let dir = path.dirname(file);
  for (let i = 0; i < 6; i++) {
    const name = path.basename(dir).trim();
    const parent = path.dirname(dir);
    if (!name || bad.test(name)) { if (parent === dir) break; dir = parent; continue; }
    const m = /^([^—–\-]{2,14})\s*[-—–]\s*/.exec(name);
    const cand = m ? m[1].trim() : name;
    if (/[\u4e00-\u9fffA-Za-z]/.test(cand) && cand.length <= 14 && !/^\d/.test(cand)) return cand;
    if (parent === dir) break;
    dir = parent;
  }
  return '';
}

const AUDIO_EXT = new Set([
  '.mp3', '.flac', '.wav', '.ogg', '.m4a', '.aac', '.wma', '.ape', '.opus', '.aiff', '.aif', '.mp4', '.webm'
]);

let win = null;
function trace(tag, extra) {
  try {
    const d = path.join(app.getPath('userData'), 'tingcai');
    fs.mkdirSync(d, { recursive: true });
    fs.appendFileSync(path.join(d, 'trace.log'),
      new Date().toISOString() + ' ' + tag + (extra ? ' ' + extra : '') + '\n', 'utf8');
  } catch (e) {}
}
process.on('uncaughtException', e => trace('uncaughtException', String(e && e.stack || e)));
process.on('unhandledRejection', e => trace('unhandledRejection', String(e && e.stack || e)));
process.on('exit', code => trace('exit', 'code=' + code));

function dataDir() {
  const d = path.join(app.getPath('userData'), 'tingcai');
  fs.mkdirSync(d, { recursive: true });
  fs.mkdirSync(path.join(d, 'lyrics'), { recursive: true });
  fs.mkdirSync(path.join(d, 'covers'), { recursive: true });
  return d;
}
function storePath() { return path.join(dataDir(), 'store.json'); }
function readStore() {
  try { return JSON.parse(fs.readFileSync(storePath(), 'utf8')) || {}; } catch (e) { return {}; }
}
function writeStore(obj) {
  try { fs.writeFileSync(storePath(), JSON.stringify(obj, null, 2), 'utf8'); } catch (e) {}
}
function safeName(s) {
  return String(s || '').replace(/[\\/:*?"<>|]/g, '_').slice(0, 120);
}

function httpGet(url, timeout = 8000, extraHeaders = {}) {
  return new Promise((resolve, reject) => {
    const mod = url.startsWith('https:') ? https : http;
    const req = mod.get(url, {
      headers: Object.assign({ 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) TingCai/1.0' }, extraHeaders)
    }, res => {
      let chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          resolve(httpGet(res.headers.location, timeout, extraHeaders));
          return;
        }
        resolve({ status: res.statusCode, body });
      });
    });
    req.setTimeout(timeout, () => { req.destroy(new Error('timeout')); });
    req.on('error', reject);
  });
}

function httpGetBuffer(url, timeout = 8000, extraHeaders = {}) {
  return new Promise((resolve, reject) => {
    const mod = url.startsWith('https:') ? https : http;
    const req = mod.get(url, {
      headers: Object.assign({
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) TingCai/1.0',
        'Referer': 'https://music.163.com/'
      }, extraHeaders)
    }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          resolve(httpGetBuffer(res.headers.location, timeout, extraHeaders));
          return;
        }
        resolve({ status: res.statusCode, body: Buffer.concat(chunks), type: res.headers['content-type'] || '' });
      });
    });
    req.setTimeout(timeout, () => { req.destroy(new Error('timeout')); });
    req.on('error', reject);
  });
}

const COVER_NAMES = ['cover', 'folder', 'album', 'artist', '封面', '专辑封面', '歌手头像'];
const localDirCoverCache = new Map();
function findLocalCover(dir, artist, album) {
  const key = [dir, artist || '', album || ''].join('|');
  if (localDirCoverCache.has(key)) return localDirCoverCache.get(key);
  let found = '';
  const names = COVER_NAMES.slice();
  if (album) names.push(album);
  if (artist) names.push(...artist.split(/[、,，]/).map(x => x.trim()).filter(Boolean));
  for (const base of names) {
    for (const ext of ['.jpg', '.jpeg', '.png', '.webp']) {
      const p = path.join(dir, base + ext);
      try {
        if (fs.statSync(p).isFile() && fs.statSync(p).size > 1024) { found = p; break; }
      } catch (e) {}
    }
    if (found) break;
  }
  localDirCoverCache.set(key, found);
  return found;
}

async function walkFolders(folders) {
  const seen = new Set();
  const out = [];
  const add = p => {
    const k = path.resolve(p).toLowerCase();
    if (seen.has(k)) return;
    seen.add(k);
    out.push(path.resolve(p));
  };
  for (const root of folders) {
    if (!root || !fs.existsSync(root)) continue;
    const stat = fs.statSync(root);
    if (stat.isFile()) {
      if (AUDIO_EXT.has(path.extname(root).toLowerCase())) add(root);
      continue;
    }
    const stack = [root];
    while (stack.length) {
      const dir = stack.pop();
      let entries = [];
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { continue; }
      for (const e of entries) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) {
          if (!/^(System Volume Information|\$RECYCLE.BIN|node_modules|\.git)$/i.test(e.name)) stack.push(p);
        } else if (AUDIO_EXT.has(path.extname(e.name).toLowerCase())) add(p);
      }
    }
  }
  return out;
}

function createWindow() {
  win = new BrowserWindow({
    width: 1120,
    height: 700,
    minWidth: 920,
    minHeight: 600,
    title: '听彩 · 我听见了旋律的色彩',
    icon: path.join(__dirname, 'icons', 'app.ico'),
    backgroundColor: '#181b22',
    show: false,
    frame: false, // 去掉 Windows 原生白色标题栏，使用深色自绘顶栏
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true
    }
  });
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  win.once('ready-to-show', () => { trace('ready-to-show'); win.show(); });
  win.on('close', () => trace('win-close'));
  win.on('closed', () => { trace('win-closed'); win = null; });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

app.on('before-quit', (e) => trace('before-quit'));
app.on('will-quit', () => trace('will-quit'));
app.on('window-all-closed', () => { trace('window-all-closed'); app.quit(); });
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) { trace('no-lock'); app.quit(); }
else {
  app.on('second-instance', () => {
    trace('second-instance');
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
  app.whenReady().then(() => {
    // 默认隐藏原生菜单栏（File / Edit / View / Window / Help）
    Menu.setApplicationMenu(null);
    trace('ready');
    createWindow();
    if (readStore().cpuExclusive) applyCpuExclusive(true);
  });
}

ipcMain.handle('store:get', () => readStore());
ipcMain.handle('store:set', (e, patch) => {
  const s = readStore();
  Object.assign(s, patch || {});
  writeStore(s);
  return s;
});

// ===== CPU 独占（复刻酷狗 HiFi 低延迟播放：高优先级 + 核心亲和 + 禁止后台节流） =====
let cpuExclusiveState = null;
function applyCpuExclusive(on) {
  const nc = Math.max(1, Math.min(os.cpus().length || 1, 62));
  const fullMask = (1n << BigInt(nc)) - 1n;
  const mask = on && nc > 1 ? fullMask & ~1n : fullMask; // 独占时保留 CPU0 给系统中断
  const priority = on ? 'High' : 'Normal';
  const cmd = "$ErrorActionPreference='Stop';" +
    "$p=Get-Process -Id " + process.pid + ";" +
    "$p.PriorityClass='" + priority + "';" +
    "$p.ProcessorAffinity=[Int64]" + mask.toString() + ";" +
    "Write-Output ($p.PriorityClass.ToString() + '|' + $p.ProcessorAffinity.ToString())";
  return new Promise((resolve) => {
    try {
      const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', cmd],
        { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '', err = '';
      child.stdout.on('data', d => out += d.toString());
      child.stderr.on('data', d => err += d.toString());
      child.on('close', code => {
        if (code === 0) {
          cpuExclusiveState = { on: !!on, priority, cores: nc, mask: mask.toString() };
          resolve({ ok: true, on: !!on, priority, cores: nc, mask: mask.toString() });
        } else resolve({ ok: false, reason: (err || out).trim().slice(0, 200) });
      });
      child.on('error', e => resolve({ ok: false, reason: String(e) }));
    } catch (e) { resolve({ ok: false, reason: String(e) }); }
  });
}
ipcMain.handle('cpu:exclusive', async (e, on) => {
  const r = await applyCpuExclusive(!!on);
  if (r.ok) writeStore(Object.assign(readStore(), { cpuExclusive: !!on }));
  return r;
});
ipcMain.handle('cpu:status', () => cpuExclusiveState);

// ===== 音频格式关联（沿用便携包内置 file_assoc.vbs，仅写 HKCU，无需管理员） =====
const { TextDecoder } = require('util');
const gbkDecoder = new TextDecoder('gbk');
function runAssoc(action) {
  const vbs = [path.join(__dirname, 'file_assoc.vbs'), path.join(__dirname, '..', '..', 'file_assoc.vbs')]
    .find(p => fs.existsSync(p)) || '';
  if (!vbs) return Promise.resolve({ ok: false, reason: '未找到 file_assoc.vbs' });
  return new Promise((resolve) => {
    try {
      const child = spawn('cscript.exe', ['//Nologo', vbs, action, '', process.execPath], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '', err = '';
      child.stdout.on('data', d => out += gbkDecoder.decode(d));
      child.stderr.on('data', d => err += gbkDecoder.decode(d));
      child.on('close', code => resolve({ ok: code === 0, output: (out || err).trim().slice(0, 300) }));
      child.on('error', e => resolve({ ok: false, reason: String(e) }));
    } catch (e) { resolve({ ok: false, reason: String(e) }); }
  });
}
ipcMain.handle('file:assoc', async (e, action) => {
  if (action === 'check') {
    return new Promise((resolve) => {
      try {
        const cmd = "$v=(Get-ItemProperty 'HKCU:\\Software\\Classes\\.mp3' -ErrorAction SilentlyContinue).'(default)';Write-Output $v";
        const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', cmd],
          { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
        let out = '';
        child.stdout.on('data', d => out += d.toString());
        child.on('close', () => resolve({ ok: true, associated: /^tingcai\.mp3$/i.test(out.trim()) }));
        child.on('error', () => resolve({ ok: true, associated: false }));
      } catch (err) { resolve({ ok: true, associated: false }); }
    });
  }
  if (action === 'unset') {
    // Windows 会为扩展名键自动生成 OpenWithProgids 子键，导致 VBS 直接删键失败；
    // 取消关联时用 PowerShell 精确删除默认值与听彩 ProgID，不影响其他打开方式。
    const exts = ['mp3', 'flac', 'wav', 'ape', 'm4a', 'aac', 'ogg', 'wma'];
    const cmds = exts.map(e =>
      "$k=[Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Software\\Classes\\." + e + "',$true);" +
      "if($k){$k.DeleteValue('',$false);$k.Close()};" +
      "Remove-Item -Path 'HKCU:\\Software\\Classes\\tingcai." + e + "' -Recurse -Force -ErrorAction SilentlyContinue"
    );
    const cmd = "$ErrorActionPreference='SilentlyContinue';" + cmds.join(';') + ";Write-Output 'OK'";
    return new Promise((resolve) => {
      try {
        const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', cmd],
          { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
        let out = '';
        child.stdout.on('data', d => out += d.toString());
        child.on('close', code => resolve({ ok: code === 0, output: out.trim() || 'OK' }));
        child.on('error', e => resolve({ ok: false, reason: String(e) }));
      } catch (e) { resolve({ ok: false, reason: String(e) }); }
    });
  }
  return runAssoc('set');
});

ipcMain.handle('dialog:folders', async () => {
  if (!win) return [];
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'multiSelections'], title: '选择音乐文件夹' });
  return r.canceled ? [] : r.filePaths;
});
ipcMain.handle('dialog:files', async () => {
  if (!win) return [];
  const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], title: '选择音频文件' });
  return r.canceled ? [] : r.filePaths;
});
ipcMain.handle('dialog:lrc', async () => {
  if (!win) return null;
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: '歌词文件', extensions: ['lrc', 'txt'] }], title: '导入歌词' });
  return r.canceled ? null : fs.readFileSync(r.filePaths[0], 'utf8');
});

// ===== CUE 整轨分曲解析 =====
function decodeCue(buf) {
  if (buf.length >= 3 && buf[0] === 0xEF && buf[1] === 0xBB && buf[2] === 0xBF) return buf.toString('utf8').slice(1);
  const u8 = buf.toString('utf8');
  if (!u8.includes('\uFFFD')) return u8;
  try { return new TextDecoder('gbk').decode(buf); } catch (e) {}
  return buf.toString('latin1');
}
function tidyPerformer(s) {
  const v = meaningful(s);
  if (!v) return '';
  const half = Math.floor(v.length / 2);
  if (v.length >= 4 && v.length % 2 === 0 && v.slice(0, half) === v.slice(half)) return v.slice(0, half);
  return v;
}
function cueTimeMs(str) {
  const m = /^(\d+):(\d{1,2}):(\d{1,2})$/.exec(String(str || '').trim());
  if (!m) return 0;
  return ((Number(m[1]) * 60 + Number(m[2])) * 1000) + Math.round(Number(m[3]) / 75 * 1000);
}
/** 从标准 PCM WAV 头推算时长与编码参数（music-metadata 对含长静默前导的大 WAV 可能解析不到 duration） */
function wavInfo(file, fileSize) {
  try {
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(64);
    const n = fs.readSync(fd, buf, 0, 64, 0);
    fs.closeSync(fd);
    if (n < 44 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') return {};
    const byteRate = buf.readUInt32LE(28);
    if (!byteRate) return {};
    let dataSize = 0;
    let off = 12;
    while (off + 8 <= n) {
      const id = buf.toString('ascii', off, off + 4);
      const sz = buf.readUInt32LE(off + 4);
      if (id === 'data') { dataSize = sz; break; }
      off += 8 + sz + (sz % 2);
    }
    if (!dataSize) dataSize = Math.max(0, (fileSize || fs.statSync(file).size) - 44);
    return {
      duration: Math.round(dataSize / byteRate * 1000),
      sampleRate: buf.readUInt32LE(24),
      bitsPerSample: buf.readUInt16LE(34),
      bitrate: Math.round(byteRate * 8)
    };
  } catch (err) { return {}; }
}
function resolveCueFile(cuePath, ref) {
  if (!ref) return '';
  const dir = path.dirname(cuePath);
  const p = path.resolve(dir, ref);
  if (fs.existsSync(p)) return p;
  try {
    const hit = fs.readdirSync(dir).find(x => x.toLowerCase() === path.basename(ref).toLowerCase());
    if (hit) return path.join(dir, hit);
  } catch (e) {}
  return '';
}
function parseCue(cuePath) {
  let text;
  try { text = decodeCue(fs.readFileSync(cuePath)); } catch (e) { return null; }
  let albumTitle = '', albumPerformer = '', fileRef = '', tracks = [], cur = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    let m;
    if ((m = /^FILE\s+"?([^"]+?)"?\s+(?:WAVE|WAV|MP3|FLAC|APE|AAC|AIFF|BINARY|PCM)\b/i.exec(line))) {
      fileRef = m[1].trim(); continue;
    }
    if ((m = /^TRACK\s+(\d+)\s+(?:AUDIO|MODE\d\/UNKNOWN)/i.exec(line))) {
      cur = { no: Number(m[1]), title: '', performer: '', startMs: 0, endMs: 0 };
      tracks.push(cur); continue;
    }
    if ((m = /^(TITLE|PERFORMER)\s+"?([^"]+?)"?\s*$/i.exec(line))) {
      const key = m[1].toLowerCase(), val = m[2].trim();
      if (cur) { if (key === 'title') cur.title = val; else cur.performer = val; }
      else { if (key === 'title' && !albumTitle) albumTitle = val; if (key === 'performer' && !albumPerformer) albumPerformer = val; }
      continue;
    }
    if (cur && (m = /^INDEX\s+(\d+)\s+(\d+:\d{1,2}:\d{1,2})/.exec(line))) {
      const ms = cueTimeMs(m[2]);
      if (Number(m[1]) === 1 && !cur.startMs) cur.startMs = ms;
    }
  }
  const audioFile = resolveCueFile(cuePath, fileRef);
  tracks = tracks.filter(t => t.startMs > 0 || t.no === 1);
  if (!audioFile || !tracks.length) return null;
  for (let i = 0; i < tracks.length; i++) {
    tracks[i].endMs = i + 1 < tracks.length ? tracks[i + 1].startMs : 0;
  }
  return { cuePath, audioFile, albumTitle, albumPerformer, tracks };
}
function walkCueFiles(folders) {
  const out = new Set();
  for (const root of folders || []) {
    if (!root || !fs.existsSync(root)) continue;
    if (fs.statSync(root).isFile()) {
      if (path.extname(root).toLowerCase() === '.cue') out.add(path.resolve(root));
      continue;
    }
    const stack = [root];
    while (stack.length) {
      const dir = stack.pop();
      let entries = [];
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { continue; }
      for (const e of entries) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) {
          if (!/^(System Volume Information|\$RECYCLE.BIN|node_modules|\.git)$/i.test(e.name)) stack.push(p);
        } else if (path.extname(e.name).toLowerCase() === '.cue') out.add(path.resolve(p));
      }
    }
  }
  return Array.from(out);
}

ipcMain.handle('library:scan', async (e, folders) => {
  const roots = folders || [];
  const allFiles = await walkFolders(roots);
  const cues = [];
  const cueAudio = new Set();
  for (const cf of walkCueFiles(roots)) {
    const parsed = parseCue(cf);
    if (parsed && parsed.tracks.length) { cues.push(parsed); cueAudio.add(parsed.audioFile.toLowerCase()); }
  }
  const files = allFiles.filter(f => !cueAudio.has(f.toLowerCase()));
  const songs = [];
  const metaCache = {};
  const parser = await mm();
  for (const file of files) {
    const d = deriveFromName(file);
    let c = {}, fmt = {}, duration = 0;
    try {
      const m = await parser.parseFile(file, { duration: true });
      c = m.common || {};
      fmt = m.format || {};
      duration = Math.round((fmt.duration || 0) * 1000);
    } catch (err) {}
    const tagTitle = meaningful(c.title);
    let tagArtists = (c.artists || []).map(meaningful).filter(Boolean).join('、') || meaningful(c.artist);
    const pathArtist = guessArtistFromPath(file);
    // 过滤明显乱码的短大写/数字标签（如 "3LOI"），改用目录名推断
    if (pathArtist && (!tagArtists || /^[A-Z0-9]{3,6}$/i.test(tagArtists) ||
        (/^[A-Za-z0-9]{2,8}$/.test(tagArtists) && /[\u4e00-\u9fff]/.test(pathArtist)))) tagArtists = pathArtist;
    let st = {};
    try { st = fs.statSync(file); } catch (err) {}
    if (!duration) { const w = wavInfo(file, st.size); duration = w.duration || 0; if (w.duration) fmt = Object.assign({}, w, fmt); }
    let cover = '';
    try {
      const pic = c.picture && c.picture[0];
      if (pic && pic.data && pic.data.length < 2 * 1024 * 1024) {
        const ext = String(pic.format || 'image/jpeg').replace('image/', '').replace('jpeg', 'jpg');
        const name = require('crypto').createHash('md5').update(file).digest('hex') + '.' + ext;
        const cf = path.join(dataDir(), 'covers', name);
        if (!fs.existsSync(cf)) fs.writeFileSync(cf, pic.data);
        cover = cf.replace(/\\/g, '/');
      }
    } catch (err) {}
    metaCache[file.toLowerCase()] = { c, fmt, duration, cover };
    songs.push({
      id: Buffer.from(file).toString('base64'),
      path: file,
      songName: tagTitle || d.title,
      singerName: tagArtists || d.artist,
      albumName: meaningful(c.album) || d.artist || pathArtist || '未知专辑',
      recordDate: c.year ? String(c.year) : '',
      genre: meaningful(c.genre && c.genre[0]),
      trackNumber: c.track ? String(c.track.no || '') : '',
      duration: duration,
      sampleRate: fmt.sampleRate || 0,
      bitsPerSample: fmt.bitsPerSample || 0,
      bitrate: fmt.bitrate || 0,
      codec: fmt.codec || '',
      container: fmt.container || '',
      lossless: !!fmt.lossless,
      size: st.size || 0,
      mtime: st.mtimeMs || 0,
      cover: cover,
      localCover: findLocalCover(path.dirname(file), d.artist, meaningful(c.album)),
      embeddedLyrics: (() => {
        try {
          const arr = Array.isArray(c.lyrics) ? c.lyrics : (c.lyrics ? [c.lyrics] : []);
          const texts = arr.map(x => String((x && x.text) || '')).filter(Boolean);
          texts.sort((a, b) => b.length - a.length);
          const t = texts[0] || '';
          return t.length > 204800 ? '' : t;
        } catch (err) { return ''; }
      })()
    });
  }
  // 将 CUE 指向的整轨替换为分曲条目
  for (const cue of cues) {
    const info = metaCache[cue.audioFile.toLowerCase()] || {};
    let st = {};
    try { st = fs.statSync(cue.audioFile); } catch (err) {}
    const wav = info.duration ? {} : wavInfo(cue.audioFile, st.size);
    const fmt = Object.assign({}, wav, info.fmt || {}), c = info.c || {};
    const dirArtist = guessArtistFromPath(cue.cuePath) || guessArtistFromPath(cue.audioFile);
    const album = meaningful(cue.albumTitle) || dirArtist || '未知专辑';
    const cover = info.cover || findLocalCover(path.dirname(cue.cuePath), dirArtist, album);
    const audioDur = info.duration || wav.duration || 0;
    cue.tracks.forEach(t => {
      const endMs = t.endMs || audioDur;
      songs.push({
        id: Buffer.from(cue.cuePath + '|' + t.no).toString('base64'),
        path: cue.audioFile,
        cue: { file: cue.cuePath, track: t.no, startMs: t.startMs, endMs: endMs },
        songName: meaningful(t.title) || (String(t.no).padStart(2, '0') + ' 未命名曲目'),
        singerName: tidyPerformer(t.performer) || tidyPerformer(cue.albumPerformer) || dirArtist || '未知歌手',
        albumName: album,
        recordDate: c.year ? String(c.year) : '',
        genre: meaningful(c.genre && c.genre[0]),
        trackNumber: String(t.no).padStart(2, '0'),
        duration: Math.max(0, endMs - t.startMs),
        sampleRate: fmt.sampleRate || 0,
        bitsPerSample: fmt.bitsPerSample || 0,
        bitrate: fmt.bitrate || 0,
        codec: fmt.codec || '',
        container: fmt.container || '',
        lossless: !!fmt.lossless,
        size: st.size || 0,
        mtime: st.mtimeMs || 0,
        cover: cover,
        localCover: findLocalCover(path.dirname(cue.cuePath), dirArtist, album),
        embeddedLyrics: ''
      });
    });
  }
  songs.sort((a, b) => {
    const p = String(a.path).toLowerCase().localeCompare(String(b.path).toLowerCase());
    if (p) return p;
    return (a.cue ? a.cue.track : 0) - (b.cue ? b.cue.track : 0);
  });
  return songs;
});

async function searchLRCLIBLyrics(q) {
  try {
    const { body } = await httpGet('https://lrclib.net/api/search?q=' + encodeURIComponent(q || ''), 8000);
    const list = JSON.parse(body);
    return (Array.isArray(list) ? list : []).slice(0, 10).map(x => ({
      source: 'lrclib',
      songName: x.trackName || '',
      singerName: x.artistName || '',
      albumName: x.albumName || '',
      duration: x.duration || 0,
      text: x.syncedLyrics || x.plainLyrics || ''
    })).filter(x => x.text);
  } catch (err) { return []; }
}

async function searchKugouLyrics(q) {
  try {
    const url = 'https://lyrics.kugou.com/search?' + new URLSearchParams({
      ver: '1', man: 'yes', client: 'mobi', keyword: q || ''
    }).toString();
    const { body } = await httpGet(url, 8000);
    const json = JSON.parse(body);
    const cands = json.candidates || [];
    const results = [];
    for (const c of cands.slice(0, 6)) {
      try {
        const dlUrl = 'https://lyrics.kugou.com/download?' + new URLSearchParams({
          ver: '1', client: 'pc', id: String(c.id), accesskey: c.accesskey, fmt: 'lrc', charset: 'utf8'
        }).toString();
        const d = JSON.parse((await httpGet(dlUrl, 8000)).body);
        if (String(d.status) === '200' && d.content) {
          results.push({
            source: 'kugou',
            songName: c.song || '',
            singerName: c.singer || '',
            duration: c.duration || 0,
            text: Buffer.from(d.content, 'base64').toString('utf8')
          });
        }
      } catch (err) {}
    }
    return results;
  } catch (err) { return []; }
}

async function searchNeteaseLyrics(q) {
  try {
    const url = 'https://music.163.com/api/search/get?s=' + encodeURIComponent(q || '') + '&type=1&limit=5';
    const j = JSON.parse((await httpGet(url, 7000, { Referer: 'https://music.163.com/' })).body);
    const list = (j.result && j.result.songs) || [];
    const out = [];
    for (const x of list.slice(0, 3)) {
      try {
        const lj = JSON.parse((await httpGet('https://music.163.com/api/song/lyric?id=' + x.id + '&lv=1&kv=1&tv=-1', 7000, { Referer: 'https://music.163.com/' })).body);
        const text = (lj.lrc && lj.lrc.lyric) || '';
        if (text) out.push({
          source: 'netease',
          songName: x.name || '',
          singerName: (x.artists || []).map(a => a.name).filter(Boolean).join('、'),
          albumName: (x.album && x.album.name) || '',
          duration: Math.round((x.duration || 0) / 1000),
          text
        });
      } catch (err) {}
    }
    return out;
  } catch (err) { return []; }
}

async function searchQQLyrics(q) {
  try {
    const url = 'https://c.y.qq.com/soso/fcgi-bin/client_search_cp?p=1&n=5&w=' + encodeURIComponent(q || '') + '&format=json';
    const t = (await httpGet(url, 7000, { Referer: 'https://y.qq.com/' })).body;
    const j = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
    const list = (j.data && j.data.song && j.data.song.list) || [];
    const out = [];
    for (const x of list.slice(0, 3)) {
      try {
        const u2 = 'https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg?songmid=' + encodeURIComponent(x.songmid) + '&format=json&nobase64=1';
        const t2 = (await httpGet(u2, 7000, { Referer: 'https://y.qq.com/' })).body;
        const j2 = JSON.parse(t2.slice(t2.indexOf('{'), t2.lastIndexOf('}') + 1));
        const text = j2.lyric || '';
        if (text) out.push({
          source: 'qq',
          songName: x.songname || '',
          singerName: (x.singer || []).map(a => a.name).filter(Boolean).join('、'),
          albumName: x.albumname || '',
          duration: x.interval || 0,
          text
        });
      } catch (err) {}
    }
    return out;
  } catch (err) { return []; }
}

ipcMain.handle('lyrics:searchLRCLIB', (e, q) => searchLRCLIBLyrics(q));
ipcMain.handle('lyrics:searchKugou', (e, q) => searchKugouLyrics(q));
ipcMain.handle('lyrics:searchNetease', (e, q) => searchNeteaseLyrics(q));
ipcMain.handle('lyrics:searchQQ', (e, q) => searchQQLyrics(q));

ipcMain.handle('lyrics:get', (e, key) => {
  const f = path.join(dataDir(), 'lyrics', safeName(key) + '.lrc');
  try { return fs.readFileSync(f, 'utf8'); } catch (err) { return ''; }
});
ipcMain.handle('lyrics:save', (e, { key, text }) => {
  const f = path.join(dataDir(), 'lyrics', safeName(key) + '.lrc');
  try {
    fs.writeFileSync(f, text || '', 'utf8');
    return { ok: true, path: f };
  } catch (err) { return { ok: false, error: String(err) }; }
});

function lyricKeyOf(song) {
  return [String((song && song.songName) || '').trim().toLowerCase(),
          String((song && song.singerName) || '').trim().toLowerCase()].join('|');
}
function cleanTitle(s) {
  return String(s || '').replace(/[（(【\[][^）)】\]]*[）)】\]]/g, '').replace(/\s*(?:ft\.?|feat\.?|with)\s*.*$/i, '').trim();
}
function splitArtists(s) {
  return String(s || '').split(/[、,，&/]/).map(x => x.trim()).filter(Boolean);
}
function lyricQuality(text) {
  const t = String(text || '').replace(/^\uFEFF/, '');
  if (!t || t.length < 12) return 0;
  if (/\uFFFD{2,}/.test(t)) return 0.15;
  const lines = t.split(/\r?\n/);
  const timed = lines.filter(l => /\[\d{1,2}:\d{2}/.test(l));
  const sung = timed.filter(l => /\[\d{1,2}:\d{2}[.:]\d{1,3}\]/.test(l));
  if (timed.length < 3) return /纯音乐|无歌词|未提供|instrumental/i.test(t) ? 0.08 : 0.35;
  const filled = timed.filter(l => l.replace(/\[[^\]]+\]/g, '').trim().length > 0).length;
  const ratio = filled / timed.length;
  const synced = sung.length / timed.length;
  let q = 0.55 + 0.25 * Math.min(1, ratio) + 0.20 * Math.min(1, synced);
  if (/纯音乐|无歌词|歌词未提供|instrumental/i.test(t) && timed.length < 8) q *= 0.3;
  if (/\uFFFD/.test(t)) q *= 0.7;
  return Math.min(1, q);
}
function scoreLyric(song, c) {
  const title = cleanTitle(song.songName);
  const ct = cleanTitle(c.songName);
  const titleSim = Math.max(similarity(title, ct), similarity(song.songName, c.songName));
  const artists = splitArtists(song.singerName);
  const cArtists = splitArtists(c.singerName);
  let artistSim = 0;
  if (artists.length && cArtists.length) {
    for (const a of artists) for (const b of cArtists) artistSim = Math.max(artistSim, similarity(a, b));
  } else if (!artists.length && !cArtists.length) artistSim = 0.6;
  const albumSim = (song.albumName && c.albumName) ? similarity(song.albumName, c.albumName) : 0.3;
  let durSim = 0.6;
  if (song.duration > 0 && c.duration > 0) {
    const diff = Math.abs(song.duration - c.duration);
    durSim = Math.max(0, 1 - diff / Math.max(8000, song.duration * 0.18));
  }
  const q = lyricQuality(c.text);
  const score = 0.42 * titleSim + 0.28 * artistSim + 0.08 * albumSim + 0.12 * durSim + 0.10 * q;
  return { item: c, score: Math.round(score * 1000) / 1000, titleSim, artistSim, durSim, quality: q };
}
ipcMain.handle('lyrics:autoMatch', async (e, { song, force } = {}) => {
  if (!song || !song.songName) return { ok: false, reason: '缺少歌曲信息' };
  const key = lyricKeyOf(song);
  if (!force) {
    try {
      const saved = fs.readFileSync(path.join(dataDir(), 'lyrics', safeName(key) + '.lrc'), 'utf8');
      if (saved && lyricQuality(saved) > 0.4) return { ok: true, cached: true, text: saved, source: '本地歌词', score: 1 };
    } catch (err) {}
    if (song.embeddedLyrics && lyricQuality(song.embeddedLyrics) > 0.4) {
      const text = song.embeddedLyrics;
      try { fs.writeFileSync(path.join(dataDir(), 'lyrics', safeName(key) + '.lrc'), text, 'utf8'); } catch (err) {}
      return { ok: true, text, source: '音频内嵌歌词', score: 1, engine: '本地智能解析' };
    }
  }
  const artist = splitArtists(song.singerName)[0] || '';
  const primary = [artist, song.songName].filter(Boolean).join(' ');
  const fallbacks = [song.songName, cleanTitle([artist, song.songName].filter(Boolean).join(' '))]
    .filter((x, i, a) => x && a.indexOf(x) === i && x !== primary);
  const queries = [primary].concat(fallbacks).slice(0, 2);
  let all = [];
  for (const q of queries) {
    const batches = await Promise.all([
      searchKugouLyrics(q),
      searchLRCLIBLyrics(q),
      searchNeteaseLyrics(q),
      searchQQLyrics(q)
    ]);
    all = all.concat(batches[0], batches[1], batches[2], batches[3]);
    const preliminary = all.map(c => scoreLyric(song, c)).sort((a, b) => b.score - a.score);
    if (preliminary.length && preliminary[0].score >= 0.72) break;
  }
  const seen = new Set();
  const ranked = all.filter(c => {
    const k = normText(c.songName) + '|' + normText(c.singerName) + '|' + c.text.slice(0, 80);
    if (seen.has(k)) return false;
    seen.add(k);
    return lyricQuality(c.text) >= 0.45;
  }).map(c => scoreLyric(song, c))
    .filter(r => r.score >= 0.50)
    .sort((a, b) => b.score - a.score)
    .slice(0, 8);
  if (!ranked.length) return { ok: false, reason: '未找到高契合度歌词', candidates: 0 };
  const chosen = ranked[0];
  const sourceName = { kugou: '酷狗', lrclib: '开放曲库', netease: '网易云音乐', qq: 'QQ音乐' }[chosen.item.source] || '开放曲库';
  const text = chosen.item.text;
  try { fs.writeFileSync(path.join(dataDir(), 'lyrics', safeName(key) + '.lrc'), text, 'utf8'); } catch (err) {}
  return {
    ok: true, text, source: sourceName, score: Math.round(chosen.score * 100),
    engine: '本地智能匹配', candidates: ranked.length,
    matched: { songName: chosen.item.songName, singerName: chosen.item.singerName }
  };
});

function normText(s) {
  return String(s || '').toLowerCase().replace(/[\s\-_()（）\[\]【】·.,，、&+]/g, '');
}
function similarity(a, b) {
  a = normText(a); b = normText(b);
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.includes(b) || b.includes(a)) return 0.78;
  const bg = s => { const set = new Set(); for (let i = 0; i < s.length - 1; i++) set.add(s.slice(i, i + 2)); return set; };
  const A = bg(a), B = bg(b);
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return A.size + B.size ? 2 * inter / (A.size + B.size) : 0;
}
async function searchCoverCandidates(kind, name, artist) {
  const q = kind === 'artist' ? name : [artist, name].filter(Boolean).join(' ');
  const out = [];
  const tasks = [];
  const neteaseType = kind === 'artist' ? 100 : 10;
  tasks.push((async () => {
    const url = 'https://music.163.com/api/search/get?s=' + encodeURIComponent(q) + '&type=' + neteaseType + '&limit=8';
    const r = await httpGet(url, 8000);
    const j = JSON.parse(r.body);
    const res = (j.result && (j.result.albums || j.result.artists)) || [];
    for (const x of res) {
      if (!x.picUrl) continue;
      out.push({
        source: '网易云音乐',
        title: x.name || '',
        artist: (x.artist && x.artist.name) || '',
        url: String(x.picUrl).replace(/^http:/, 'https:') + '?param=300y300'
      });
    }
  })().catch(() => {}));
  if (kind === 'album') {
    tasks.push((async () => {
      const url = 'https://c.y.qq.com/soso/fcgi-bin/client_search_cp?p=1&n=6&w=' + encodeURIComponent(q) + '&format=json';
      const r = await httpGet(url, 8000, { Referer: 'https://y.qq.com/' });
      const j = JSON.parse(r.body.replace(/^[^(]*\(/, '').replace(/\);?$/, ''));
      const list = (j.data && j.data.song && j.data.song.list) || [];
      for (const x of list) {
        if (!x.albummid) continue;
        out.push({
          source: 'QQ音乐',
          title: x.albumname || '',
          artist: (x.singer && x.singer[0] && x.singer[0].name) || '',
          url: 'https://y.gtimg.cn/music/photo_new/T002R300x300M000' + x.albummid + '.jpg'
        });
      }
    })().catch(() => {}));
  }
  await Promise.all(tasks);
  return out.map(c => {
    const score = kind === 'artist'
      ? similarity(name, c.title)
      : (0.62 * similarity(name, c.title) + 0.38 * similarity(artist || '', c.artist));
    return Object.assign(c, { score: Math.round(score * 100) / 100 });
  }).filter(c => c.score >= 0.42).sort((a, b) => b.score - a.score).slice(0, 6);
}

ipcMain.handle('covers:smart', async (e, { kind, name, artist, force } = {}) => {
  if (!name) return { ok: false, reason: '缺少名称' };
  const cacheKey = (kind === 'artist' ? 'ar:' : 'al:') + name.toLowerCase() + '|' + String(artist || '').toLowerCase();
  const cf = path.join(dataDir(), 'covers', crypto.createHash('md5').update(cacheKey).digest('hex') + '.jpg');
  if (!force && fs.existsSync(cf)) return { ok: true, path: cf, cached: true };
  try {
    const cands = await searchCoverCandidates(kind, name, artist);
    if (!cands.length) return { ok: false, reason: '未匹配到图片' };
    for (const c of cands.slice(0, 4)) {
      try {
        const r = await httpGetBuffer(c.url, 8000);
        if (r.status === 200 && r.body.length > 2048 && /image/i.test(r.type)) {
          fs.writeFileSync(cf, r.body);
          return { ok: true, path: cf, source: c.source, title: c.title, artist: c.artist,
            score: c.score, engine: '本地评分' };
        }
      } catch (err) {}
    }
    return { ok: false, reason: '图片下载失败' };
  } catch (err) { return { ok: false, reason: String(err) }; }
});

// ===== DTS / 非常规编码解码桥接 =====
// 部分 DTS 6.1 WAV 伪装成 PCM WAV 头，Chromium 会把它当 PCM 播放成白噪音。
// 播放前做轻量启发式检测，必要时用内置 FFmpeg 转码为立体声 PCM 并缓存。
let ffmpegExePromise = null;
function ffmpegExe() {
  if (ffmpegExePromise) return ffmpegExePromise;
  ffmpegExePromise = (async () => {
    const userBin = path.join(dataDir(), 'bin', 'ffmpeg.exe');
    if (fs.existsSync(userBin)) return userBin;
    const gz = path.join(__dirname, 'bin', 'ffmpeg.exe.gz');
    if (!fs.existsSync(gz)) return null;
    fs.mkdirSync(path.dirname(userBin), { recursive: true });
    const tmp = userBin + '.tmp';
    await new Promise((resolve, reject) => {
      const inp = fs.createReadStream(gz);
      const out = fs.createWriteStream(tmp);
      inp.on('error', reject);
      out.on('error', reject);
      out.on('finish', resolve);
      inp.pipe(zlib.createGunzip()).pipe(out);
    });
    fs.renameSync(tmp, userBin);
    return userBin;
  })().catch(() => null);
  return ffmpegExePromise;
}

function probeCodec(exe, file) {
  return new Promise(resolve => {
    const p = spawn(exe, ['-hide_banner', '-i', file], { windowsHide: true });
    let err = '';
    p.stderr.on('data', d => { err += d.toString('utf8'); if (err.length > 12000) p.kill(); });
    p.on('error', () => resolve({ ok: false, codec: '' }));
    p.on('close', () => {
      const m = /Audio:\s*([a-z0-9_]+)/i.exec(err);
      resolve({ ok: true, codec: m ? m[1].toLowerCase() : '' });
    });
  });
}

const transcodeJobs = new Map();
function transcodeToPcm(exe, file, out) {
  if (transcodeJobs.has(out)) return transcodeJobs.get(out);
  const job = new Promise((resolve, reject) => {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    const p = spawn(exe, [
      '-hide_banner', '-loglevel', 'error', '-y', '-i', file,
      '-vn', '-ac', '2', '-ar', '44100', '-c:a', 'pcm_s16le', out
    ], { windowsHide: true });
    let err = '';
    p.stderr.on('data', d => { err += d.toString('utf8'); });
    p.on('error', reject);
    p.on('close', code => {
      if (code === 0 && fs.existsSync(out) && fs.statSync(out).size > 44) resolve(out);
      else reject(new Error(err.trim() || ('ffmpeg exit ' + code)));
    });
  }).finally(() => transcodeJobs.delete(out));
  transcodeJobs.set(out, job);
  return job;
}

const NATIVE_EXT = new Set(['.mp3', '.flac', '.ogg', '.oga', '.m4a', '.aac', '.mp4', '.webm', '.wav']);
const fileUrl = p => 'file:///' + p.replace(/\\/g, '/');

ipcMain.handle('audio:prepare', async (e, song) => {
  const file = typeof song === 'string' ? song : song && song.path;
  if (!file || !fs.existsSync(file)) return { ok: false, url: '' };
  const orig = fileUrl(file);
  const ext = path.extname(file).toLowerCase();
  // WAV 容器可能伪装 PCM 头封装 DTS/AC3 码流，统一探测真实编码（约 50ms）
  const needProbe = ext === '.wav' || !NATIVE_EXT.has(ext);
  if (!needProbe) return { ok: true, url: orig, direct: true };
  const exe = await ffmpegExe();
  if (!exe) return { ok: true, url: orig, direct: true, warning: '缺少解码组件' };
  const info = await probeCodec(exe, file);
  const nativePcm = info.ok && /^pcm_/.test(info.codec);
  if (nativePcm) return { ok: true, url: orig, direct: true };
  const st = fs.statSync(file);
  const key = crypto.createHash('sha1').update(file + '|' + st.size + '|' + st.mtimeMs).digest('hex').slice(0, 24);
  const out = path.join(dataDir(), 'transcode', key + '.wav');
  if (fs.existsSync(out) && fs.statSync(out).size > 44) {
    return { ok: true, url: fileUrl(out), codec: info.codec, cached: true, direct: false };
  }
  try {
    const t0 = Date.now();
    await transcodeToPcm(exe, file, out);
    return { ok: true, url: fileUrl(out), codec: info.codec, ms: Date.now() - t0, direct: false };
  } catch (err) {
    return { ok: true, url: orig, direct: true, warning: String(err) };
  }
});

// ===== GitHub 版本更新 =====
function cmpVersion(a, b) {
  const pa = String(a || '0.0.0').replace(/^v/i, '').split('.').map(Number);
  const pb = String(b || '0.0.0').replace(/^v/i, '').split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}

function downloadToFile(url, dest, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (redirects > 5) return reject(new Error('重定向过多'));
    const mod = url.startsWith('https:') ? https : http;
    const req = mod.get(url, { headers: { 'User-Agent': 'TingCai-Updater' } }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        return resolve(downloadToFile(res.headers.location, dest, redirects + 1));
      }
      if (res.statusCode !== 200) return reject(new Error('HTTP ' + res.statusCode));
      const tmp = dest + '.part';
      const out = fs.createWriteStream(tmp);
      res.pipe(out);
      out.on('finish', () => { fs.renameSync(tmp, dest); resolve(dest); });
      out.on('error', reject);
      res.on('error', reject);
    });
    req.setTimeout(180000, () => req.destroy(new Error('下载超时')));
    req.on('error', reject);
  });
}

ipcMain.handle('update:check', async () => {
  const current = require('./package.json').version;
  try {
    const r = await httpGet('https://api.github.com/repos/ccplancc/tingcai-player/releases/latest', 10000, {
      'User-Agent': 'TingCai-Updater', 'Accept': 'application/vnd.github+json', 'Referer': ''
    });
    if (r.status !== 200) return { ok: false, current, reason: 'GitHub 返回 ' + r.status };
    const j = JSON.parse(r.body);
    const latest = String(j.tag_name || '').replace(/^v/i, '');
    const asset = (j.assets || []).find(a => /\.zip$/i.test(a.name));
    return {
      ok: true, current, latest, tag: j.tag_name, name: j.name || '',
      notes: j.body || '', url: j.html_url || 'https://github.com/ccplancc/tingcai-player/releases',
      publishedAt: j.published_at || '', hasUpdate: cmpVersion(latest, current) > 0,
      asset: asset ? { name: asset.name, size: asset.size, url: asset.browser_download_url } : null
    };
  } catch (err) { return { ok: false, current, reason: String(err) }; }
});

ipcMain.handle('update:install', async (e, info) => {
  try {
    const url = info && info.asset && info.asset.url;
    if (!url || !/^https:\/\/github\.com\/ccplancc\/tingcai-player\/releases\/download\//.test(url)) {
      return { ok: false, reason: '无效的更新地址' };
    }
    const appDir = path.dirname(process.execPath);
    if (!fs.existsSync(path.join(appDir, '听彩.exe'))) return { ok: false, reason: '当前为开发模式，请使用便携版更新' };
    const base = path.join(dataDir(), 'update');
    fs.mkdirSync(base, { recursive: true });
    const zip = path.join(base, 'TingCai_update.zip');
    await downloadToFile(url, zip);
    const stage = path.join(base, 'staging');
    if (fs.existsSync(stage)) fs.rmSync(stage, { recursive: true, force: true });
    fs.mkdirSync(stage, { recursive: true });
    await new Promise((resolve, reject) => {
      const p = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command',
        'Expand-Archive -LiteralPath "' + zip + '" -DestinationPath "' + stage + '" -Force'], { windowsHide: true });
      let err = '';
      p.stderr.on('data', d => { err += d.toString('utf8'); });
      p.on('error', reject);
      p.on('close', c => c === 0 ? resolve() : reject(new Error(err || ('解压失败 ' + c))));
    });
    const src = path.join(stage, '听彩');
    if (!fs.existsSync(path.join(src, '听彩.exe'))) return { ok: false, reason: '更新包校验失败' };
    const vbs = path.join(base, 'apply_update.vbs');
    const lines = [
      'Option Explicit',
      'Dim appDir, srcDir, exe, fso, sh, wmi, q, i',
      'appDir = WScript.Arguments(0)',
      'srcDir = WScript.Arguments(1)',
      'exe = WScript.Arguments(2)',
      'Set fso = CreateObject("Scripting.FileSystemObject")',
      'Set sh = CreateObject("WScript.Shell")',
      'Set wmi = GetObject("winmgmts:.\\root\\cimv2")',
      'For i = 1 To 40',
      '  q = "Select * From Win32_Process Where Name = \x27" & exe & "\x27"',
      '  If wmi.ExecQuery(q).Count = 0 Then Exit For',
      '  WScript.Sleep 250',
      'Next',
      'WScript.Sleep 400',
      'On Error Resume Next',
      'CopyDir srcDir, appDir',
      'If Err.Number <> 0 Then',
      '  MsgBox "更新文件替换失败，请手动解压更新包到：" & vbCrLf & appDir, 16, "听彩更新"',
      '  WScript.Quit 1',
      'End If',
      'sh.Run """" & fso.BuildPath(appDir, exe) & """", 1, False',
      'Sub CopyDir(fromD, toD)',
      '  Dim f, subF',
      '  If Not fso.FolderExists(toD) Then fso.CreateFolder(toD)',
      '  For Each f In fso.GetFolder(fromD).Files',
      '    fso.CopyFile f.Path, fso.BuildPath(toD, f.Name), True',
      '  Next',
      '  For Each subF In fso.GetFolder(fromD).SubFolders',
      '    CopyDir subF.Path, fso.BuildPath(toD, subF.Name)',
      '  Next',
      'End Sub'
    ];
    fs.writeFileSync(vbs, lines.join('\r\n'), 'utf8');
    spawn('wscript.exe', [vbs, appDir, src, '听彩.exe'], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    return { ok: true, tag: info.tag, size: info.asset.size };
  } catch (err) { return { ok: false, reason: String(err) }; }
});

ipcMain.handle('shell:openPath', (e, p) => { try { shell.showItemInFolder(p); } catch (err) {} });
ipcMain.handle('shell:openUrl', (e, url) => { try { if (/^https:\/\//.test(url)) shell.openExternal(url); } catch (err) {} });
ipcMain.handle('win:minimize', () => { if (win) win.minimize(); });
ipcMain.handle('win:close', () => { if (win) win.close(); });
