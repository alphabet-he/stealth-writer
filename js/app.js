import { listRepoFiles, getRepoFile, putRepoFile } from './github.js';
import {
  escapeHtml,
  buildVSCodeTree,
  DECOY_CODE_FILES,
  DECOY_AI_DIALOGS,
  renderHighlightedCode,
} from './decoys.js';
import {
  setProseText,
  getProseText,
  getProseSelection,
  setProseSelection,
  normalizeProseDOM,
  insertPlainTextIntoProse,
  getProseCaretMetrics,
} from './prose.js';

// ============================================================
// CONFIG & STATE
// ============================================================
const DEFAULTS = {
  owner: 'alphabet-he',
  repo: 'stealth-writer-notes',
  file: 'draft.md',
  theme: 'vscode', // 'vscode' | 'ai' | 'light' | 'dark'
};

const STORAGE_KEYS = {
  token: 'sw_gh_token',
  owner: 'sw_gh_owner',
  repo: 'sw_gh_repo',
  file: 'sw_gh_file',
  theme: 'sw_theme',
  vscSplit: 'sw_vsc_split',
  aiSplit: 'sw_ai_split',
  centerScroll: 'sw_center_scroll',
  proseMode: 'sw_cn_prose',
  cleanFont: 'sw_clean_font',
  cleanFontSize: 'sw_clean_font_size',
  cleanLetterSpacing: 'sw_clean_letter_spacing',
  cleanLineHeight: 'sw_clean_line_height',
  cleanParaGap: 'sw_clean_para_gap',
  metaCache: 'sw_meta_cache',
  draftPrefix: 'sw_draft_',
};

const META_FILE = '.meta.json';

const CLEAN_FONTS = {
  sans: 'var(--font-sans)',
  serif: 'var(--font-serif)',
  wenkai: 'var(--font-wenkai)',
  fangsong: 'var(--font-fangsong)',
};
const CLEAN_WEBFONT_URLS = {
  serif: 'https://cdn.jsdelivr.net/npm/@fontsource/noto-serif-sc/400.css',
  wenkai: 'https://cdn.jsdelivr.net/npm/lxgw-wenkai-screen-webfont@1.7.0/style.css',
  fangsong: 'https://cdn.jsdelivr.net/npm/@chinese-fonts/zqfs@3.0.0/dist/ZhuqueFangsong-Regular/result.css',
};
const loadedWebFonts = new Set();

const TYPO_LIMITS = {
  fontSize: { min: 14, max: 22, step: 1 },
  letterSpacing: { min: 0, max: 0.06, step: 0.01 },
  lineHeight: { min: 1.4, max: 2.4, step: 0.1 },
  paraGap: { min: 0.2, max: 1.6, step: 0.1 },
};

function getCleanTypoDefaults() {
  const isMobile = window.matchMedia('(max-width: 768px)').matches;
  return {
    cleanFont: 'sans',
    cleanFontSize: isMobile ? 16 : 17,
    cleanLetterSpacing: 0.01,
    cleanLineHeight: isMobile ? 1.8 : 1.9,
    cleanParaGap: 0.7,
  };
}

function clampTypoValue(val, { min, max }, fallback) {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.round(Math.max(min, Math.min(max, num)) * 100) / 100;
}

const THEME_ORDER = ['vscode', 'ai', 'light', 'dark'];
const THEME_LABELS = {
  vscode: '摸鱼-VSCode',
  ai: '摸鱼-AI Agent',
  light: '纯净-明亮',
  dark: '纯净-暗黑',
};

const state = {
  token: '',
  owner: DEFAULTS.owner,
  repo: DEFAULTS.repo,
  file: DEFAULTS.file,
  theme: DEFAULTS.theme,
  sha: null,
  remoteContent: '',
  files: [],
  meta: {},
  metaSha: null,
  dirty: false,
  busy: false,
  conflict: false,
  folderState: {},
  vscSplitOpen: window.innerWidth >= 1080,
  vscSplitFileId: DECOY_CODE_FILES[0].id,
  aiSplitOpen: window.innerWidth >= 1120,
  aiSplitDialogId: DECOY_AI_DIALOGS[0].id,
  centerScroll: true,
  proseMode: false,
  cleanFont: 'sans',
  cleanFontSize: 16,
  cleanLetterSpacing: 0.01,
  cleanLineHeight: 1.8,
  cleanParaGap: 0.7,
};

// ============================================================
// DOM REFS
// ============================================================
const $ = (id) => document.getElementById(id);
const editor = $('editor');
const proseEditor = $('proseEditor');
const gutter = $('gutter');
const fileListEl = $('fileList');
const sidebar = $('sidebar');
const sidebarOverlay = $('sidebarOverlay');
const settingsModal = $('settingsModal');
const renameModal = $('renameModal');
const renameInput = $('renameInput');
const toastEl = $('toast');

let toastTimer = null;
function showToast(msg, ms = 2200) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), ms);
}

// ============================================================
// CONFIG LOAD & URL HASH IMPORT
// ============================================================
function loadConfig() {
  if (location.hash && location.hash.length > 1) {
    const params = new URLSearchParams(location.hash.slice(1));
    const hashToken = params.get('token');
    if (hashToken) {
      localStorage.setItem(STORAGE_KEYS.token, hashToken.trim());
      if (params.get('owner')) localStorage.setItem(STORAGE_KEYS.owner, params.get('owner').trim());
      if (params.get('repo')) localStorage.setItem(STORAGE_KEYS.repo, params.get('repo').trim());
      if (params.get('file')) localStorage.setItem(STORAGE_KEYS.file, params.get('file').trim());
      history.replaceState(null, '', location.pathname + location.search);
      showToast('已从配置链接导入 GitHub Token');
    }
  }

  state.token = localStorage.getItem(STORAGE_KEYS.token) || '';
  state.owner = localStorage.getItem(STORAGE_KEYS.owner) || DEFAULTS.owner;
  state.repo = localStorage.getItem(STORAGE_KEYS.repo) || DEFAULTS.repo;
  state.file = localStorage.getItem(STORAGE_KEYS.file) || DEFAULTS.file;

  const isMobile = window.matchMedia('(max-width: 768px)').matches;
  const defaultTheme = isMobile ? 'dark' : DEFAULTS.theme;
  const savedTheme = localStorage.getItem(STORAGE_KEYS.theme);
  state.theme = THEME_ORDER.includes(savedTheme) ? savedTheme : defaultTheme;

  const savedVscSplit = localStorage.getItem(STORAGE_KEYS.vscSplit);
  if (savedVscSplit !== null) state.vscSplitOpen = savedVscSplit === '1';

  const savedAiSplit = localStorage.getItem(STORAGE_KEYS.aiSplit);
  if (savedAiSplit !== null) state.aiSplitOpen = savedAiSplit === '1';

  const savedCenterScroll = localStorage.getItem(STORAGE_KEYS.centerScroll);
  state.centerScroll = savedCenterScroll === null ? true : savedCenterScroll === '1';

  const savedProseMode = localStorage.getItem(STORAGE_KEYS.proseMode);
  state.proseMode = savedProseMode === '1';

  const typoDefaults = getCleanTypoDefaults();
  const savedCleanFont = localStorage.getItem(STORAGE_KEYS.cleanFont);
  state.cleanFont = Object.prototype.hasOwnProperty.call(CLEAN_FONTS, savedCleanFont)
    ? savedCleanFont
    : typoDefaults.cleanFont;

  const savedSize = localStorage.getItem(STORAGE_KEYS.cleanFontSize);
  state.cleanFontSize =
    savedSize === null
      ? typoDefaults.cleanFontSize
      : clampTypoValue(savedSize, TYPO_LIMITS.fontSize, typoDefaults.cleanFontSize);

  const savedLetter = localStorage.getItem(STORAGE_KEYS.cleanLetterSpacing);
  state.cleanLetterSpacing =
    savedLetter === null
      ? typoDefaults.cleanLetterSpacing
      : clampTypoValue(savedLetter, TYPO_LIMITS.letterSpacing, typoDefaults.cleanLetterSpacing);

  const savedLine = localStorage.getItem(STORAGE_KEYS.cleanLineHeight);
  state.cleanLineHeight =
    savedLine === null
      ? typoDefaults.cleanLineHeight
      : clampTypoValue(savedLine, TYPO_LIMITS.lineHeight, typoDefaults.cleanLineHeight);

  const savedPara = localStorage.getItem(STORAGE_KEYS.cleanParaGap);
  state.cleanParaGap =
    savedPara === null
      ? typoDefaults.cleanParaGap
      : clampTypoValue(savedPara, TYPO_LIMITS.paraGap, typoDefaults.cleanParaGap);

  loadMetaCache();
}

// ============================================================
// DUAL-NAME METADATA (stealth-name <-> real-name via .meta.json)
// ============================================================
function sanitizeMetaMap(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [key, val] of Object.entries(raw)) {
    if (typeof key === 'string' && typeof val === 'string') {
      const k = key.trim();
      const v = val.trim();
      if (k && v && v !== k) out[k] = v;
    }
  }
  return out;
}

function loadMetaCache() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.metaCache);
    state.meta = raw ? sanitizeMetaMap(JSON.parse(raw)) : {};
  } catch {
    state.meta = {};
  }
}

function saveMetaCache() {
  try {
    localStorage.setItem(STORAGE_KEYS.metaCache, JSON.stringify(state.meta));
  } catch {
    // ignore quota errors
  }
}

function getDisplayName(stealthName) {
  if (!stealthName) return '';
  return state.meta[stealthName] || stealthName;
}

function getThemeFileName(stealthName) {
  return isCleanTheme() ? getDisplayName(stealthName) : stealthName;
}

function generateStealthName() {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const base = `${yyyy}-${mm}-${dd}-note`;
  const existing = new Set([...state.files, state.file].filter(Boolean));
  if (!existing.has(`${base}.md`)) return `${base}.md`;
  let n = 2;
  while (existing.has(`${base}-${n}.md`)) n += 1;
  return `${base}-${n}.md`;
}

async function fetchMeta() {
  if (!state.token) return;
  try {
    const result = await getRepoFile({
      token: state.token,
      owner: state.owner,
      repo: state.repo,
      path: META_FILE,
    });
    if (result.notFound) {
      state.metaSha = null;
      state.meta = {};
    } else {
      state.metaSha = result.sha;
      try {
        state.meta = sanitizeMetaMap(JSON.parse(result.content || '{}'));
      } catch {
        state.meta = {};
      }
    }
    saveMetaCache();
    renderFileList();
    updateStatusUI();
  } catch (err) {
    console.warn('Fetch meta failed:', err);
  }
}

async function persistRealName(stealthName, nextRealName) {
  const cleaned = (nextRealName || '').trim();
  if (!cleaned || cleaned === stealthName) {
    delete state.meta[stealthName];
  } else {
    state.meta[stealthName] = cleaned;
  }
  saveMetaCache();
  renderFileList();
  updateStatusUI();

  if (!state.token) {
    showToast('Renamed (local only)', 1600);
    return;
  }

  const writeMeta = async () => {
    const content = JSON.stringify(state.meta, null, 2) + '\n';
    return putRepoFile({
      token: state.token,
      owner: state.owner,
      repo: state.repo,
      path: META_FILE,
      content,
      sha: state.metaSha,
    });
  };

  try {
    let result = await writeMeta();
    if (result.conflict) {
      const latest = await getRepoFile({
        token: state.token,
        owner: state.owner,
        repo: state.repo,
        path: META_FILE,
      });
      state.metaSha = latest.notFound ? null : latest.sha;
      let merged = {};
      if (!latest.notFound) {
        try {
          merged = sanitizeMetaMap(JSON.parse(latest.content || '{}'));
        } catch {
          merged = {};
        }
      }
      if (!cleaned || cleaned === stealthName) {
        delete merged[stealthName];
      } else {
        merged[stealthName] = cleaned;
      }
      state.meta = merged;
      saveMetaCache();
      renderFileList();
      updateStatusUI();
      result = await writeMeta();
    }
    if (!result.conflict && result.sha) {
      state.metaSha = result.sha;
      showToast('Renamed ✓', 1500);
    } else {
      showToast('Rename sync conflict, please retry', 2500);
    }
  } catch (err) {
    console.warn('Save meta failed:', err);
    showToast('Rename saved locally (sync failed)', 2500);
  }
}

function isCleanTheme() {
  return state.theme === 'light' || state.theme === 'dark';
}

function isProseActive() {
  return state.proseMode && isCleanTheme();
}

// ============================================================
// MOBILE CLEAN HEADER AUTO-HIDE (Typing hide, dot/keyboard-dismiss reveal)
// ============================================================
const mobileMediaQuery = window.matchMedia('(max-width: 768px)');
let mobileHeaderHidden = false;
let mobileLastWidth = window.innerWidth;
let mobileBaselineViewportHeight = Math.max(
  window.innerHeight,
  window.visualViewport ? window.visualViewport.height : 0
);
let mobileKeyboardOpen = false;

function isMobileCleanMode() {
  return mobileMediaQuery.matches && isCleanTheme();
}

function setMobileHeaderHidden(hidden) {
  const next = !!hidden && isMobileCleanMode();
  if (mobileHeaderHidden === next) return;
  mobileHeaderHidden = next;
  if (mobileHeaderHidden) closeTypoPopover();
  document.body.classList.toggle('mobile-header-hidden', mobileHeaderHidden);
}

// ============================================================
// CLEAN TYPOGRAPHY POPOVER (Font & Font Size only)
// ============================================================
let typoPopoverOpen = false;

function ensureCleanWebFont(fontKey) {
  const url = CLEAN_WEBFONT_URLS[fontKey];
  if (!url || loadedWebFonts.has(fontKey)) return;
  loadedWebFonts.add(fontKey);
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = url;
  document.head.appendChild(link);
}

function applyCleanTypography({ save = true } = {}) {
  const defaults = getCleanTypoDefaults();
  const fontKey = Object.prototype.hasOwnProperty.call(CLEAN_FONTS, state.cleanFont)
    ? state.cleanFont
    : defaults.cleanFont;
  ensureCleanWebFont(fontKey);

  const size = Math.round(clampTypoValue(state.cleanFontSize, TYPO_LIMITS.fontSize, defaults.cleanFontSize));
  const letter = clampTypoValue(state.cleanLetterSpacing, TYPO_LIMITS.letterSpacing, defaults.cleanLetterSpacing);
  const line = clampTypoValue(state.cleanLineHeight, TYPO_LIMITS.lineHeight, defaults.cleanLineHeight);
  const para = clampTypoValue(state.cleanParaGap, TYPO_LIMITS.paraGap, defaults.cleanParaGap);

  state.cleanFont = fontKey;
  state.cleanFontSize = size;
  state.cleanLetterSpacing = letter;
  state.cleanLineHeight = line;
  state.cleanParaGap = para;

  document.body.style.setProperty('--clean-font', CLEAN_FONTS[fontKey]);
  document.body.style.setProperty('--clean-font-size', `${size}px`);
  document.body.style.setProperty('--clean-letter-spacing', `${letter}em`);
  document.body.style.setProperty('--clean-line-height', String(line));
  document.body.style.setProperty('--clean-para-gap', `${para}em`);

  if (save) {
    localStorage.setItem(STORAGE_KEYS.cleanFont, fontKey);
    localStorage.setItem(STORAGE_KEYS.cleanFontSize, String(size));
    localStorage.setItem(STORAGE_KEYS.cleanLetterSpacing, String(letter));
    localStorage.setItem(STORAGE_KEYS.cleanLineHeight, String(line));
    localStorage.setItem(STORAGE_KEYS.cleanParaGap, String(para));
  }

  document.querySelectorAll('[data-clean-font]').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-clean-font') === fontKey);
  });

  const valSize = $('cleanFontSizeVal');
  if (valSize) valSize.textContent = `${size}px`;
  if ($('cleanFontDecBtn')) $('cleanFontDecBtn').disabled = size <= TYPO_LIMITS.fontSize.min;
  if ($('cleanFontIncBtn')) $('cleanFontIncBtn').disabled = size >= TYPO_LIMITS.fontSize.max;

  const valLetter = $('cleanLetterVal');
  if (valLetter) valLetter.textContent = letter === 0 ? '0' : `${letter.toFixed(2)}em`;
  if ($('cleanLetterDecBtn')) $('cleanLetterDecBtn').disabled = letter <= TYPO_LIMITS.letterSpacing.min;
  if ($('cleanLetterIncBtn')) $('cleanLetterIncBtn').disabled = letter >= TYPO_LIMITS.letterSpacing.max;

  const valLine = $('cleanLineVal');
  if (valLine) valLine.textContent = line.toFixed(1);
  if ($('cleanLineDecBtn')) $('cleanLineDecBtn').disabled = line <= TYPO_LIMITS.lineHeight.min;
  if ($('cleanLineIncBtn')) $('cleanLineIncBtn').disabled = line >= TYPO_LIMITS.lineHeight.max;

  const valPara = $('cleanParaVal');
  if (valPara) valPara.textContent = `${para.toFixed(1)}em`;
  if ($('cleanParaDecBtn')) $('cleanParaDecBtn').disabled = para <= TYPO_LIMITS.paraGap.min;
  if ($('cleanParaIncBtn')) $('cleanParaIncBtn').disabled = para >= TYPO_LIMITS.paraGap.max;

  const paraRow = $('cleanParaRow');
  if (paraRow) {
    const proseOn = isProseActive();
    paraRow.classList.toggle('is-prose-hint', !proseOn);
    paraRow.title = proseOn ? '' : 'Paragraph spacing applies in Prose Mode';
  }

  syncLastCaretY();
}

function resetCleanTypography() {
  const defaults = getCleanTypoDefaults();
  state.cleanFont = defaults.cleanFont;
  state.cleanFontSize = defaults.cleanFontSize;
  state.cleanLetterSpacing = defaults.cleanLetterSpacing;
  state.cleanLineHeight = defaults.cleanLineHeight;
  state.cleanParaGap = defaults.cleanParaGap;
  localStorage.removeItem(STORAGE_KEYS.cleanFont);
  localStorage.removeItem(STORAGE_KEYS.cleanFontSize);
  localStorage.removeItem(STORAGE_KEYS.cleanLetterSpacing);
  localStorage.removeItem(STORAGE_KEYS.cleanLineHeight);
  localStorage.removeItem(STORAGE_KEYS.cleanParaGap);
  applyCleanTypography({ save: false });
}

function setTypoPopoverOpen(open) {
  const next = !!open && isCleanTheme();
  typoPopoverOpen = next;
  const pop = $('cleanTypoPopover');
  const btn = $('cleanTypoBtn');
  if (pop) pop.classList.toggle('hidden', !next);
  if (btn) {
    btn.classList.toggle('active', next);
    btn.setAttribute('aria-expanded', next ? 'true' : 'false');
  }
}

function closeTypoPopover() {
  if (!typoPopoverOpen) return;
  setTypoPopoverOpen(false);
}

function hideMobileHeaderOnTyping() {
  if (!isMobileCleanMode()) return;
  setMobileHeaderHidden(true);
}

function handleMobileViewportChange() {
  const currentWidth = window.innerWidth;
  const currentHeight = window.visualViewport ? window.visualViewport.height : window.innerHeight;

  // Reset baseline on orientation/width change
  if (Math.abs(currentWidth - mobileLastWidth) > 40) {
    mobileLastWidth = currentWidth;
    mobileBaselineViewportHeight = currentHeight;
    mobileKeyboardOpen = false;
    if (!isMobileCleanMode()) {
      setMobileHeaderHidden(false);
    }
    return;
  }

  if (currentHeight > mobileBaselineViewportHeight) {
    mobileBaselineViewportHeight = currentHeight;
  }

  const keyboardDelta = mobileBaselineViewportHeight - currentHeight;
  const nowOpen = keyboardDelta > 120;

  if (mobileKeyboardOpen && !nowOpen) {
    // Soft keyboard was dismissed -> restore header automatically
    setMobileHeaderHidden(false);
  }
  mobileKeyboardOpen = nowOpen;

  if (!isMobileCleanMode()) {
    setMobileHeaderHidden(false);
  }
}

// ============================================================
// THEME MANAGEMENT
// ============================================================
function applyTheme(theme) {
  state.theme = THEME_ORDER.includes(theme) ? theme : 'vscode';
  localStorage.setItem(STORAGE_KEYS.theme, state.theme);

  const isClean = state.theme === 'light' || state.theme === 'dark';
  document.body.classList.toggle('theme-vscode', state.theme === 'vscode');
  document.body.classList.toggle('theme-ai', state.theme === 'ai');
  document.body.classList.toggle('theme-clean', isClean);
  document.body.classList.toggle('theme-light', state.theme === 'light');
  document.body.classList.toggle('theme-dark', state.theme === 'dark');

  const themeColors = {
    vscode: '#1e1e1e',
    ai: '#212121',
    light: '#f8f8f6',
    dark: '#161618',
  };
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) themeMeta.content = themeColors[state.theme];

  // Update clean light/dark toggle button icon only
  const cleanToggle = $('cleanThemeToggle');
  if (cleanToggle) {
    cleanToggle.textContent = state.theme === 'light' ? '☾' : '☀';
    cleanToggle.title = state.theme === 'light' ? 'Dark theme' : 'Light theme';
    cleanToggle.setAttribute('aria-label', cleanToggle.title);
  }

  closeMobileSidebar();
  if (!isCleanTheme()) {
    setMobileHeaderHidden(false);
    closeTypoPopover();
    closeRenameModal();
  }
  renderFileList();
  renderSplitPane();
  syncEditorViewMode();
  updateGutter();
  updateStatusUI();
  syncLastCaretY();
}

function syncEditorViewMode({ preserveHistory = false } = {}) {
  const active = isProseActive();
  const wasActive = document.body.classList.contains('prose-mode-active');
  document.body.classList.toggle('prose-mode-active', active);

  const proseCheckbox = $('cfgProseMode');
  if (proseCheckbox) proseCheckbox.checked = state.proseMode;
  const cleanProseToggle = $('cleanProseToggle');
  if (cleanProseToggle) cleanProseToggle.checked = state.proseMode;

  if (active && !wasActive) {
    setProseText(proseEditor, editor.value);
  }

  if (active !== wasActive) {
    if (!preserveHistory) {
      resetHistory(editor.value);
    }
    lastCaretY = null;
  }

  const paraRow = $('cleanParaRow');
  if (paraRow) {
    paraRow.classList.toggle('is-prose-hint', !active);
    paraRow.title = active ? '' : 'Paragraph spacing applies in Prose Mode';
  }
}

function applyProseMode(enabled, { notifyIfNonClean = false } = {}) {
  state.proseMode = !!enabled;
  localStorage.setItem(STORAGE_KEYS.proseMode, state.proseMode ? '1' : '0');
  syncEditorViewMode();
  if (notifyIfNonClean && state.proseMode && !isProseActive()) {
    showToast('已开启传统中文模式（切换至纯净主题生效）', 2400);
  }
}

function applyCenterScroll(enabled) {
  state.centerScroll = !!enabled;
  localStorage.setItem(STORAGE_KEYS.centerScroll, state.centerScroll ? '1' : '0');
  document.body.classList.toggle('center-scroll-on', state.centerScroll);
  const checkbox = $('cfgCenterScroll');
  if (checkbox) checkbox.checked = state.centerScroll;
  const cleanCenterToggle = $('cleanCenterToggle');
  if (cleanCenterToggle) cleanCenterToggle.checked = state.centerScroll;
  syncLastCaretY();
}

function cycleTheme() {
  const idx = THEME_ORDER.indexOf(state.theme);
  const next = THEME_ORDER[(idx + 1) % THEME_ORDER.length];
  applyTheme(next);
  showToast(`已切换主题：${THEME_LABELS[next]}`, 1500);
}

// ============================================================
// GUTTER, CURSOR, CHAR COUNT, STATUS
// ============================================================
function updateGutter() {
  if (state.theme !== 'vscode') return;
  const lines = editor.value.split('\n').length;
  const arr = [];
  for (let i = 1; i <= Math.max(lines, 35); i++) arr.push(i);
  gutter.textContent = arr.join('\n');
  gutter.scrollTop = editor.scrollTop;
}

function updateCursorAndCount() {
  const text = editor.value;
  const chars = text.replace(/\s/g, '').length;
  $('vscCharCount').textContent = `${chars} chars`;
  $('aiCharCount').textContent = `${chars} chars`;
  $('cleanCharCount').textContent = `${chars} chars`;

  const pos = editor.selectionStart || 0;
  const before = text.slice(0, pos).split('\n');
  const ln = before.length;
  const col = before[before.length - 1].length + 1;
  $('vscCursorPos').textContent = `Ln ${ln}, Col ${col}`;
}

function updateStatusUI(customText) {
  const dirty = state.dirty;
  $('vscTabName').textContent = state.file;
  $('vscBreadRepo').textContent = state.repo;
  $('vscBreadFile').textContent = state.file;
  $('vscTitleText').textContent = `${state.repo} — ${state.file}`;
  $('aiHeaderFile').textContent = state.file;
  $('cleanFileName').textContent = getDisplayName(state.file);

  $('vscTabDirty').classList.toggle('visible', dirty);
  $('actDirtyBadge').classList.toggle('visible', dirty);
  $('vscBranchText').textContent = dirty ? 'main*' : 'main';

  const bar = $('vscStatusBar');
  bar.classList.toggle('dirty', dirty && !state.conflict);
  bar.classList.toggle('error', state.conflict);

  const aiStatusBtn = $('aiStatusBtn');
  aiStatusBtn.classList.toggle('dirty', dirty && !state.conflict);
  aiStatusBtn.classList.toggle('error', state.conflict);

  const cleanStatusBtn = $('cleanStatusBtn');
  cleanStatusBtn.classList.toggle('dirty', dirty && !state.conflict);
  cleanStatusBtn.classList.toggle('error', state.conflict);

  const cleanRevealBtn = $('cleanHeaderRevealBtn');
  if (cleanRevealBtn) {
    cleanRevealBtn.classList.toggle('dirty', dirty && !state.conflict);
    cleanRevealBtn.classList.toggle('error', state.conflict);
  }

  let statusText;
  if (customText) {
    statusText = customText;
  } else if (state.conflict) {
    statusText = '⚠ conflict';
  } else if (dirty) {
    statusText = '● unsynced';
  } else {
    statusText = '✓ synced';
  }

  $('vscSyncStatus').textContent = statusText;
  aiStatusBtn.textContent = statusText;
  cleanStatusBtn.textContent = statusText;

  if (state.theme === 'vscode') {
    document.title = `${dirty ? '● ' : ''}${state.file} — ${state.repo} — Visual Studio Code`;
  } else if (state.theme === 'ai') {
    document.title = 'Agent Workspace';
  } else {
    document.title = `${dirty ? '● ' : ''}${getDisplayName(state.file)}`;
  }
}

// ============================================================
// SIDEBAR RENDERING (Per Theme)
// ============================================================
function renderFileList() {
  if (state.theme === 'vscode') {
    renderVSCodeTree();
  } else if (state.theme === 'ai') {
    renderAIThreads();
  } else {
    renderCleanFileList();
  }
}

function renderVSCodeTree() {
  const tree = buildVSCodeTree(state.files);
  const rows = [];

  function walk(nodes, depth) {
    for (const node of nodes) {
      const padLeft = 10 + depth * 13;
      if (node.type === 'folder') {
        if (state.folderState[node.id] === undefined) {
          state.folderState[node.id] = !!node.defaultOpen;
        }
        const isOpen = state.folderState[node.id];
        rows.push(`
          <div class="tree-row folder" data-folder="${escapeHtml(node.id)}" style="padding-left:${padLeft}px">
            <span class="tree-chevron">${isOpen ? '▾' : '▸'}</span>
            <span>${escapeHtml(node.name)}</span>
          </div>
        `);
        if (isOpen && node.children) {
          walk(node.children, depth + 1);
        }
      } else if (node.type === 'real-file') {
        const active = node.path === state.file ? 'active' : '';
        rows.push(`
          <div class="tree-row ${active}" data-real-file="${escapeHtml(node.path)}" style="padding-left:${padLeft + 14}px">
            <span class="file-badge ${node.badgeClass}">${node.badge}</span>
            <span>${escapeHtml(node.name)}</span>
          </div>
        `);
      } else if (node.type === 'openable') {
        const splitActive = state.vscSplitOpen && state.vscSplitFileId === node.id ? 'split-active' : '';
        rows.push(`
          <div class="tree-row ${splitActive}" data-split-code="${escapeHtml(node.id)}" style="padding-left:${padLeft + 14}px" title="点击在右侧分屏中打开">
            <span class="file-badge ${node.badgeClass}">${node.badge}</span>
            <span>${escapeHtml(node.name)}</span>
            <span class="badge-openable">◫</span>
          </div>
        `);
      } else {
        rows.push(`
          <div class="tree-row muted" style="padding-left:${padLeft + 14}px">
            <span class="file-badge ${node.badgeClass}">${node.badge}</span>
            <span>${escapeHtml(node.name)}</span>
          </div>
        `);
      }
    }
  }

  walk(tree, 0);
  fileListEl.innerHTML = rows.join('');

  fileListEl.querySelectorAll('[data-folder]').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.getAttribute('data-folder');
      state.folderState[id] = !state.folderState[id];
      renderVSCodeTree();
    });
  });

  fileListEl.querySelectorAll('[data-real-file]').forEach((el) => {
    el.addEventListener('click', () => switchRealFile(el.getAttribute('data-real-file')));
  });

  fileListEl.querySelectorAll('[data-split-code]').forEach((el) => {
    el.addEventListener('click', () => {
      state.vscSplitFileId = el.getAttribute('data-split-code');
      state.vscSplitOpen = true;
      localStorage.setItem(STORAGE_KEYS.vscSplit, '1');
      closeMobileSidebar();
      renderSplitPane();
      renderVSCodeTree();
    });
  });
}

function renderAIThreads() {
  const files = state.files.length ? state.files : [state.file];
  let html = '';

  for (const name of files) {
    const active = name === state.file ? 'active' : '';
    html += `
      <div class="ai-thread-item ${active}" data-real-file="${escapeHtml(name)}">
        <span>💬</span>
        <span>${escapeHtml(name)}</span>
      </div>
    `;
  }

  html += `<div class="ai-side-label">Previous 7 Days</div>`;
  for (const dlg of DECOY_AI_DIALOGS) {
    const splitActive = state.aiSplitOpen && state.aiSplitDialogId === dlg.id ? 'split-active' : '';
    html += `
      <div class="ai-thread-item ${splitActive}" data-split-dialog="${escapeHtml(dlg.id)}" title="点击在右侧分屏打开对话">
        <span>◫</span>
        <span>${escapeHtml(dlg.title)}</span>
      </div>
    `;
  }

  html += `
    <div class="ai-side-label">Earlier</div>
    <div class="ai-thread-item muted"><span>💬</span><span>Optimize PostgreSQL composite index</span></div>
    <div class="ai-thread-item muted"><span>💬</span><span>iOS WebKit scroll bounce fix</span></div>
    <div class="ai-thread-item muted"><span>💬</span><span>GRPC deadline exceeded triage</span></div>
  `;

  fileListEl.innerHTML = html;

  fileListEl.querySelectorAll('[data-real-file]').forEach((el) => {
    el.addEventListener('click', () => switchRealFile(el.getAttribute('data-real-file')));
  });

  fileListEl.querySelectorAll('[data-split-dialog]').forEach((el) => {
    el.addEventListener('click', () => {
      state.aiSplitDialogId = el.getAttribute('data-split-dialog');
      state.aiSplitOpen = true;
      localStorage.setItem(STORAGE_KEYS.aiSplit, '1');
      closeMobileSidebar();
      renderSplitPane();
      renderAIThreads();
    });
  });
}

function bindCleanRenameTrigger(el, getStealthName) {
  if (!el) return;
  let longPressTimer = null;
  let startX = 0;
  let startY = 0;

  const clearTimer = () => {
    if (longPressTimer) {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    }
  };

  el.addEventListener('contextmenu', (e) => {
    if (!isCleanTheme()) return;
    e.preventDefault();
    e.stopPropagation();
    openRenameModal({ mode: 'rename', stealthName: getStealthName() });
  });

  el.addEventListener(
    'touchstart',
    (e) => {
      if (!isCleanTheme() || e.touches.length !== 1) return;
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      clearTimer();
      longPressTimer = setTimeout(() => {
        longPressTimer = null;
        el.dataset.suppressClick = '1';
        setTimeout(() => {
          delete el.dataset.suppressClick;
        }, 450);
        if (navigator.vibrate) navigator.vibrate(15);
        openRenameModal({ mode: 'rename', stealthName: getStealthName() });
      }, 500);
    },
    { passive: true }
  );

  el.addEventListener(
    'touchmove',
    (e) => {
      if (!longPressTimer || e.touches.length !== 1) return;
      const dx = Math.abs(e.touches[0].clientX - startX);
      const dy = Math.abs(e.touches[0].clientY - startY);
      if (dx > 10 || dy > 10) clearTimer();
    },
    { passive: true }
  );

  el.addEventListener('touchend', clearTimer, { passive: true });
  el.addEventListener('touchcancel', clearTimer, { passive: true });
}

function renderCleanFileList() {
  const files = state.files.length ? state.files : [state.file];
  fileListEl.innerHTML = files
    .map((name) => {
      const active = name === state.file ? 'active' : '';
      const display = getDisplayName(name);
      return `<div class="clean-file-item ${active}" data-real-file="${escapeHtml(name)}" title="${escapeHtml(display)} (${escapeHtml(name)})"><span>📄</span><span>${escapeHtml(display)}</span></div>`;
    })
    .join('');

  fileListEl.querySelectorAll('[data-real-file]').forEach((el) => {
    const stealthName = el.getAttribute('data-real-file');
    bindCleanRenameTrigger(el, () => stealthName);
    el.addEventListener('click', () => {
      if (el.dataset.suppressClick === '1') {
        delete el.dataset.suppressClick;
        return;
      }
      switchRealFile(stealthName);
    });
  });
}

function switchRealFile(target) {
  closeMobileSidebar();
  if (!target || target === state.file) return;
  if (state.dirty && !confirm(`当前 ${getThemeFileName(state.file)} 有未推送的改动，确定切换文件吗？（本地草稿已暂存）`)) {
    return;
  }
  state.file = target;
  localStorage.setItem(STORAGE_KEYS.file, target);
  pullFile();
}

// ============================================================
// SPLIT WINDOW RENDERING (VSCode Code Pane + AI Dialog Pane)
// ============================================================
function renderSplitPane() {
  const vscSplitPane = $('vscSplitPane');
  const aiSplitPane = $('aiSplitPane');

  // VSCode Split Pane
  const showVscSplit = state.theme === 'vscode' && state.vscSplitOpen;
  vscSplitPane.classList.toggle('hidden', !showVscSplit);
  if (showVscSplit) {
    const current = DECOY_CODE_FILES.find((f) => f.id === state.vscSplitFileId) || DECOY_CODE_FILES[0];
    $('vscSplitTabs').innerHTML = DECOY_CODE_FILES.map((f) => {
      const active = f.id === current.id ? 'active' : '';
      return `
        <div class="vsc-tab ${active}" data-split-tab="${escapeHtml(f.id)}">
          <span class="file-badge ${f.badgeClass}">${f.badge}</span>
          <span>${escapeHtml(f.name)}</span>
        </div>
      `;
    }).join('');

    $('vscSplitTabs').querySelectorAll('[data-split-tab]').forEach((el) => {
      el.addEventListener('click', () => {
        state.vscSplitFileId = el.getAttribute('data-split-tab');
        renderSplitPane();
        renderVSCodeTree();
      });
    });

    $('vscSplitBreadcrumb').textContent = current.id.replace(/\//g, ' › ');
    $('vscSplitCode').innerHTML = renderHighlightedCode(current.lang, current.content);
  }

  // AI Agent Split Pane
  const showAiSplit = state.theme === 'ai' && state.aiSplitOpen;
  aiSplitPane.classList.toggle('hidden', !showAiSplit);
  const aiSplitToggleBtn = $('aiSplitToggleBtn');
  if (aiSplitToggleBtn) aiSplitToggleBtn.classList.toggle('active', showAiSplit);

  if (showAiSplit) {
    const dlg = DECOY_AI_DIALOGS.find((d) => d.id === state.aiSplitDialogId) || DECOY_AI_DIALOGS[0];
    $('aiSplitTabs').innerHTML = DECOY_AI_DIALOGS.map((d) => {
      const active = d.id === dlg.id ? 'active' : '';
      return `<button class="ai-split-tab ${active}" data-ai-tab="${escapeHtml(d.id)}">${escapeHtml(d.title)}</button>`;
    }).join('');

    $('aiSplitTabs').querySelectorAll('[data-ai-tab]').forEach((el) => {
      el.addEventListener('click', () => {
        state.aiSplitDialogId = el.getAttribute('data-ai-tab');
        renderSplitPane();
        renderAIThreads();
      });
    });

    $('aiSplitBody').innerHTML = dlg.turns
      .map(
        (t) => `
        <div class="ai-demo-turn">
          <div class="ai-demo-user">${escapeHtml(t.user)}</div>
          <div class="ai-demo-tool">▸ ${escapeHtml(t.tool)}</div>
          <div class="ai-demo-assistant">
            <div class="ai-avatar">A</div>
            <div class="ai-demo-content">${t.assistantHtml}</div>
          </div>
        </div>
      `
      )
      .join('');
  }
}

function toggleVSCodeSplit() {
  state.vscSplitOpen = !state.vscSplitOpen;
  localStorage.setItem(STORAGE_KEYS.vscSplit, state.vscSplitOpen ? '1' : '0');
  renderSplitPane();
  renderVSCodeTree();
  syncLastCaretY();
}

function toggleAISplit() {
  state.aiSplitOpen = !state.aiSplitOpen;
  localStorage.setItem(STORAGE_KEYS.aiSplit, state.aiSplitOpen ? '1' : '0');
  renderSplitPane();
  renderAIThreads();
  syncLastCaretY();
}

// ============================================================
// GITHUB SYNC ACTIONS
// ============================================================
async function fetchFileList() {
  if (!state.token) return;
  try {
    const files = await listRepoFiles({
      token: state.token,
      owner: state.owner,
      repo: state.repo,
    });
    if (files) {
      state.files = files;
      if (!state.files.includes(state.file)) {
        state.files.unshift(state.file);
      }
      renderFileList();
    }
  } catch (err) {
    console.warn('List files failed:', err);
  }
}

async function pullFile() {
  if (!state.token) {
    openSettings();
    return;
  }
  if (state.busy) return;
  state.busy = true;
  state.conflict = false;
  updateStatusUI('pulling...');

  try {
    const result = await getRepoFile({
      token: state.token,
      owner: state.owner,
      repo: state.repo,
      path: state.file,
    });

    state.sha = result.sha;
    state.remoteContent = result.content;
    editor.value = result.content;
    if (isProseActive()) {
      setProseText(proseEditor, result.content);
    }
    state.dirty = false;
    resetHistory(result.content);
    lastCaretY = null;

    updateGutter();
    updateCursorAndCount();
    renderFileList();

    if (result.notFound) {
      updateStatusUI('● unsynced');
      showToast(`新文件 ${getThemeFileName(state.file)}，按 ⌘S 推送创建`);
    } else {
      localStorage.setItem(STORAGE_KEYS.draftPrefix + state.file, result.content);
      updateStatusUI();
      showToast(`已拉取最新 ${getThemeFileName(state.file)}`, 1500);
    }
  } catch (err) {
    updateStatusUI('pull failed');
    showToast(err.message || '拉取失败，请检查网络或 Token', 3500);
  } finally {
    state.busy = false;
  }
}

async function pushFile() {
  if (!state.token) {
    openSettings();
    return;
  }
  if (state.busy) return;
  state.busy = true;
  updateStatusUI('pushing...');

  try {
    const content = editor.value;
    const result = await putRepoFile({
      token: state.token,
      owner: state.owner,
      repo: state.repo,
      path: state.file,
      content,
      sha: state.sha,
    });

    if (result.conflict) {
      state.conflict = true;
      updateStatusUI();
      showToast('远端已有更新 (409 冲突)，请先备份文本再点击拉取', 4000);
      return;
    }

    state.sha = result.sha;
    state.remoteContent = content;
    state.dirty = false;
    state.conflict = false;

    localStorage.setItem(STORAGE_KEYS.draftPrefix + state.file, content);
    updateStatusUI();
    showToast('已推送到 GitHub ✓', 1500);

    if (!state.files.includes(state.file)) {
      fetchFileList();
    }
  } catch (err) {
    updateStatusUI('push failed');
    showToast(err.message || '推送失败', 3500);
  } finally {
    state.busy = false;
  }
}

function createNewFile() {
  if (state.dirty && !confirm(`当前 ${getThemeFileName(state.file)} 有未推送的改动，确定新建文档吗？（本地草稿已暂存）`)) {
    return;
  }
  const stealthName = generateStealthName();
  if (isCleanTheme()) {
    openRenameModal({ mode: 'create', stealthName });
    return;
  }
  openNewStealthFile(stealthName);
}

function openNewStealthFile(stealthName, realName = '') {
  closeMobileSidebar();
  state.file = stealthName;
  localStorage.setItem(STORAGE_KEYS.file, stealthName);
  if (!state.files.includes(stealthName)) {
    state.files.unshift(stealthName);
  }
  if (realName && realName.trim() && realName.trim() !== stealthName) {
    persistRealName(stealthName, realName.trim());
  } else {
    renderFileList();
    updateStatusUI();
  }
  if (state.token) {
    pullFile();
  } else {
    state.sha = null;
    state.remoteContent = '';
    editor.value = '';
    if (isProseActive()) setProseText(proseEditor, '');
    state.dirty = false;
    resetHistory('');
    lastCaretY = null;
    updateGutter();
    updateCursorAndCount();
    renderFileList();
    updateStatusUI('● unsynced');
  }
}

// ============================================================
// RENAME / NEW DOC MODAL (Clean Theme Only)
// ============================================================
let renameModalState = null;

function openRenameModal({ mode = 'rename', stealthName }) {
  if (!stealthName || !isCleanTheme()) return;
  setMobileHeaderHidden(false);
  closeTypoPopover();
  renameModalState = { mode, stealthName };
  $('renameModalTitle').textContent = mode === 'create' ? 'New Document' : 'Rename';
  $('renameModalSub').textContent = `File: ${stealthName}`;
  renameInput.placeholder = mode === 'create' ? 'Title (optional)' : stealthName;
  renameInput.value = mode === 'create' ? '' : state.meta[stealthName] || '';
  renameModal.classList.remove('hidden');
  requestAnimationFrame(() => {
    renameInput.focus();
    renameInput.select();
  });
}

function closeRenameModal() {
  renameModalState = null;
  renameModal.classList.add('hidden');
}

function submitRenameModal() {
  if (!renameModalState) return;
  const { mode, stealthName } = renameModalState;
  const value = renameInput.value.trim();
  closeRenameModal();
  if (mode === 'create') {
    openNewStealthFile(stealthName, value);
  } else {
    persistRealName(stealthName, value);
  }
}

$('btnCancelRename')?.addEventListener('click', closeRenameModal);
$('btnConfirmRename')?.addEventListener('click', submitRenameModal);
renameModal?.addEventListener('click', (e) => {
  if (e.target === renameModal) closeRenameModal();
});
renameInput?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    submitRenameModal();
  } else if (e.key === 'Escape') {
    e.preventDefault();
    closeRenameModal();
  }
});

// ============================================================
// SETTINGS MODAL
// ============================================================
function openSettings() {
  setMobileHeaderHidden(false);
  closeTypoPopover();
  $('cfgTheme').value = state.theme;
  $('cfgCenterScroll').checked = state.centerScroll;
  $('cfgProseMode').checked = state.proseMode;
  $('cfgToken').value = state.token;
  $('cfgOwner').value = state.owner;
  $('cfgRepo').value = state.repo;
  $('cfgFile').value = state.file;
  settingsModal.classList.remove('hidden');
}

function closeSettings() {
  settingsModal.classList.add('hidden');
}

$('cfgTheme').addEventListener('change', (e) => {
  applyTheme(e.target.value);
});

$('cfgCenterScroll').addEventListener('change', (e) => {
  applyCenterScroll(e.target.checked);
});

$('cfgProseMode').addEventListener('change', (e) => {
  applyProseMode(e.target.checked, { notifyIfNonClean: true });
});

$('btnSaveSettings').addEventListener('click', () => {
  const theme = $('cfgTheme').value;
  const centerScroll = $('cfgCenterScroll').checked;
  const proseMode = $('cfgProseMode').checked;
  const token = $('cfgToken').value.trim();
  const owner = $('cfgOwner').value.trim() || DEFAULTS.owner;
  const repo = $('cfgRepo').value.trim() || DEFAULTS.repo;
  const file = $('cfgFile').value.trim() || DEFAULTS.file;

  applyTheme(theme);
  applyCenterScroll(centerScroll);
  applyProseMode(proseMode);

  if (!token) {
    closeSettings();
    showToast('外观已保存（未填 Token，暂未同步）');
    return;
  }

  state.token = token;
  state.owner = owner;
  state.repo = repo;
  state.file = file;

  localStorage.setItem(STORAGE_KEYS.token, token);
  localStorage.setItem(STORAGE_KEYS.owner, owner);
  localStorage.setItem(STORAGE_KEYS.repo, repo);
  localStorage.setItem(STORAGE_KEYS.file, file);

  closeSettings();
  fetchFileList();
  fetchMeta();
  pullFile();
});

$('btnCloseSettings').addEventListener('click', closeSettings);

$('btnClearToken').addEventListener('click', () => {
  localStorage.removeItem(STORAGE_KEYS.token);
  state.token = '';
  $('cfgToken').value = '';
  showToast('已清除本地 Token');
});

$('btnCopyMagicLink').addEventListener('click', async () => {
  const token = $('cfgToken').value.trim() || state.token;
  const owner = $('cfgOwner').value.trim() || state.owner;
  const repo = $('cfgRepo').value.trim() || state.repo;
  const file = $('cfgFile').value.trim() || state.file;
  if (!token) {
    showToast('请先输入 Token 再复制链接');
    return;
  }
  const hash = new URLSearchParams({ token, owner, repo, file }).toString();
  const magicUrl = `${location.origin}${location.pathname}#${hash}`;
  try {
    await navigator.clipboard.writeText(magicUrl);
    showToast('已复制！发给手机点开即可自动配置（注意保密）', 3000);
  } catch {
    prompt('复制以下链接发送到手机打开：', magicUrl);
  }
});

settingsModal.addEventListener('click', (e) => {
  if (e.target === settingsModal) closeSettings();
});

// ============================================================
// MOBILE / CLEAN DRAWER
// ============================================================
function toggleMobileSidebar() {
  setMobileHeaderHidden(false);
  closeTypoPopover();
  sidebar.classList.toggle('open');
  sidebarOverlay.classList.toggle('open');
}
function closeMobileSidebar() {
  sidebar.classList.remove('open');
  sidebarOverlay.classList.remove('open');
}

$('vscMenuBtn').addEventListener('click', toggleMobileSidebar);
$('aiMenuBtn').addEventListener('click', toggleMobileSidebar);
$('cleanMenuBtn').addEventListener('click', toggleMobileSidebar);
sidebarOverlay.addEventListener('click', closeMobileSidebar);

// ============================================================
// TYPEWRITER CENTER SCROLL (Mirror Div Caret Measurement)
// ============================================================
let mirrorDiv = null;
let lastCaretY = null;
let centerScrollRaf = null;
let isComposing = false;

const MIRROR_PROPS = [
  'boxSizing',
  'fontFamily',
  'fontSize',
  'fontWeight',
  'fontStyle',
  'letterSpacing',
  'wordSpacing',
  'lineHeight',
  'lineBreak',
  'textTransform',
  'textIndent',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
  'borderTopWidth',
  'borderRightWidth',
  'borderBottomWidth',
  'borderLeftWidth',
  'tabSize',
];

function getCaretMetrics() {
  if (!mirrorDiv) {
    mirrorDiv = document.createElement('div');
    mirrorDiv.setAttribute('aria-hidden', 'true');
    Object.assign(mirrorDiv.style, {
      position: 'fixed',
      top: '-9999px',
      left: '-9999px',
      visibility: 'hidden',
      pointerEvents: 'none',
      whiteSpace: 'pre-wrap',
      wordWrap: 'break-word',
      overflowWrap: 'break-word',
      overflow: 'hidden',
    });
    document.body.appendChild(mirrorDiv);
  }

  const style = window.getComputedStyle(editor);
  for (const prop of MIRROR_PROPS) {
    mirrorDiv.style[prop] = style[prop];
  }
  mirrorDiv.style.width = `${editor.clientWidth}px`;

  const pos = editor.selectionStart || 0;
  mirrorDiv.textContent = editor.value.slice(0, pos);
  const marker = document.createElement('span');
  marker.textContent = '\u200b';
  mirrorDiv.appendChild(marker);

  const fontSize = parseFloat(style.fontSize) || 16;
  const lineHeight = parseFloat(style.lineHeight) || fontSize * 1.65;
  return { top: marker.offsetTop, lineHeight };
}

function getActiveCaretMetrics() {
  if (isProseActive()) {
    return getProseCaretMetrics(proseEditor);
  }
  if (!editor || editor.clientWidth === 0) return null;
  return getCaretMetrics();
}

function syncLastCaretY() {
  const metrics = getActiveCaretMetrics();
  if (metrics) lastCaretY = metrics.top;
}

// Anchor ratio from top of visible editor area (55% for Clean themes, 50% for VSCode/AI)
const CLEAN_SCROLL_ANCHOR_RATIO = 0.55;
const DEFAULT_SCROLL_ANCHOR_RATIO = 0.5;

function getVisibleEditorHeight(targetEl) {
  const rect = targetEl.getBoundingClientRect();
  const vv = window.visualViewport;
  if (vv) {
    const visibleBottom = vv.offsetTop + vv.height;
    const visibleHeight = visibleBottom - rect.top;
    if (visibleHeight > 80) {
      return Math.min(targetEl.clientHeight, visibleHeight);
    }
  }
  return targetEl.clientHeight;
}

function scrollCaretToCenter(metrics) {
  if (!state.centerScroll) return;
  const resolved = metrics || getActiveCaretMetrics();
  if (!resolved) return;
  const targetEl = isProseActive() ? proseEditor : editor;
  const visibleHeight = getVisibleEditorHeight(targetEl);
  const anchorRatio = isCleanTheme() ? CLEAN_SCROLL_ANCHOR_RATIO : DEFAULT_SCROLL_ANCHOR_RATIO;
  const targetTop = Math.max(0, resolved.top + resolved.lineHeight / 2 - visibleHeight * anchorRatio);
  if (centerScrollRaf) cancelAnimationFrame(centerScrollRaf);
  centerScrollRaf = requestAnimationFrame(() => {
    centerScrollRaf = null;
    targetEl.scrollTo({ top: targetTop, behavior: 'smooth' });
  });
}

function handleEditLineCenter() {
  if (isComposing) return;
  const metrics = getActiveCaretMetrics();
  if (!metrics) return;
  const prevY = lastCaretY;
  lastCaretY = metrics.top;
  if (state.centerScroll && prevY !== null && Math.abs(metrics.top - prevY) > metrics.lineHeight * 0.4) {
    scrollCaretToCenter(metrics);
  }
}

// ============================================================
// UNDO / REDO HISTORY STACK
// ============================================================
const HISTORY_LIMIT = 200;
const HISTORY_DEBOUNCE_MS = 450;

const editHistory = {
  undoStack: [],
  redoStack: [],
  current: { value: '', start: 0, end: 0, proseSel: null },
  lastEditTime: 0,
  lastEditKind: '',
  selectionMoved: false,
  isApplying: false,
};

function getUndoButtons() {
  return [$('vscUndoBtn'), $('aiUndoBtn'), $('cleanUndoBtn')].filter(Boolean);
}

function getRedoButtons() {
  return [$('vscRedoBtn'), $('aiRedoBtn'), $('cleanRedoBtn')].filter(Boolean);
}

function updateHistoryButtons() {
  const canUndo = editHistory.undoStack.length > 0;
  const canRedo = editHistory.redoStack.length > 0;
  for (const btn of getUndoButtons()) btn.disabled = !canUndo;
  for (const btn of getRedoButtons()) btn.disabled = !canRedo;
}

function captureSelectionSnapshot(value = editor.value) {
  if (isProseActive()) {
    return {
      value,
      start: 0,
      end: 0,
      proseSel: getProseSelection(proseEditor) || {
        startPara: 0,
        startOffset: 0,
        endPara: 0,
        endOffset: 0,
      },
    };
  }
  const start = Math.min(editor.selectionStart || 0, value.length);
  const end = Math.min(editor.selectionEnd || 0, value.length);
  return { value, start, end, proseSel: null };
}

function cloneSnapshot(snap) {
  return {
    value: snap.value,
    start: snap.start,
    end: snap.end,
    proseSel: snap.proseSel ? { ...snap.proseSel } : null,
  };
}

function sameProseSel(a, b) {
  if (!a || !b) return a === b;
  return (
    a.startPara === b.startPara &&
    a.startOffset === b.startOffset &&
    a.endPara === b.endPara &&
    a.endOffset === b.endOffset
  );
}

function resetHistory(value = editor.value) {
  editHistory.undoStack = [];
  editHistory.redoStack = [];
  editHistory.current = captureSelectionSnapshot(value);
  editHistory.lastEditTime = 0;
  editHistory.lastEditKind = '';
  editHistory.selectionMoved = false;
  updateHistoryButtons();
}

function syncSelectionTracking() {
  if (isComposing || editHistory.isApplying) return;
  if (editor.value !== editHistory.current.value) return;
  syncLastCaretY();

  if (isProseActive()) {
    const sel = getProseSelection(proseEditor);
    if (sel && !sameProseSel(sel, editHistory.current.proseSel)) {
      editHistory.current.proseSel = sel;
      editHistory.selectionMoved = true;
    }
    return;
  }

  const start = editor.selectionStart || 0;
  const end = editor.selectionEnd || 0;
  if (start !== editHistory.current.start || end !== editHistory.current.end) {
    editHistory.current.start = start;
    editHistory.current.end = end;
    editHistory.selectionMoved = true;
  }
}

function getEditKind(inputType) {
  if (!inputType) return 'other';
  if (inputType.startsWith('delete')) return 'delete';
  if (inputType.startsWith('insert')) return 'insert';
  return 'other';
}

function recordHistory({ inputType = '', forceSplit = false } = {}) {
  if (editHistory.isApplying || isComposing) return;
  const value = editor.value;
  if (value === editHistory.current.value) return;

  const nextSnap = captureSelectionSnapshot(value);
  const now = Date.now();
  const kind = getEditKind(inputType);
  const lenDiff = Math.abs(value.length - editHistory.current.value.length);

  const isBreakInput =
    inputType === 'insertLineBreak' ||
    inputType === 'insertParagraph' ||
    inputType === 'insertFromPaste' ||
    inputType === 'insertFromDrop' ||
    inputType === 'deleteByCut';

  const shouldSplit =
    forceSplit ||
    isBreakInput ||
    editHistory.undoStack.length === 0 ||
    editHistory.selectionMoved ||
    now - editHistory.lastEditTime > HISTORY_DEBOUNCE_MS ||
    (kind !== 'other' && editHistory.lastEditKind && kind !== editHistory.lastEditKind) ||
    lenDiff > 2;

  if (shouldSplit) {
    editHistory.undoStack.push(cloneSnapshot(editHistory.current));
    if (editHistory.undoStack.length > HISTORY_LIMIT) {
      editHistory.undoStack.shift();
    }
  }

  editHistory.redoStack = [];
  editHistory.current = nextSnap;
  editHistory.lastEditTime = isBreakInput || forceSplit ? 0 : now;
  editHistory.lastEditKind = kind;
  editHistory.selectionMoved = false;
  updateHistoryButtons();
}

function applyHistorySnapshot(snapshot) {
  editHistory.isApplying = true;
  editor.value = snapshot.value;

  if (isProseActive()) {
    setProseText(proseEditor, snapshot.value);
    if (document.activeElement !== proseEditor) {
      proseEditor.focus({ preventScroll: true });
    }
    if (snapshot.proseSel) {
      setProseSelection(proseEditor, snapshot.proseSel);
    }
  } else {
    if (document.activeElement !== editor) {
      editor.focus({ preventScroll: true });
    }
    editor.setSelectionRange(snapshot.start, snapshot.end);
  }

  state.dirty = editor.value !== state.remoteContent;
  localStorage.setItem(STORAGE_KEYS.draftPrefix + state.file, editor.value);
  updateGutter();
  updateCursorAndCount();
  updateStatusUI();
  updateHistoryButtons();
  handleEditLineCenter();
  editHistory.isApplying = false;
}

function performUndo() {
  if (editHistory.undoStack.length === 0) return;
  editHistory.redoStack.push(cloneSnapshot(editHistory.current));
  const prev = editHistory.undoStack.pop();
  editHistory.current = cloneSnapshot(prev);
  editHistory.lastEditTime = 0;
  editHistory.selectionMoved = false;
  applyHistorySnapshot(prev);
}

function performRedo() {
  if (editHistory.redoStack.length === 0) return;
  editHistory.undoStack.push(cloneSnapshot(editHistory.current));
  const next = editHistory.redoStack.pop();
  editHistory.current = cloneSnapshot(next);
  editHistory.lastEditTime = 0;
  editHistory.selectionMoved = false;
  applyHistorySnapshot(next);
}

// ============================================================
// EDITOR & KEYBOARD SHORTCUTS
// ============================================================
editor.addEventListener('compositionstart', () => {
  isComposing = true;
  hideMobileHeaderOnTyping();
});

editor.addEventListener('compositionend', () => {
  isComposing = false;
  state.dirty = editor.value !== state.remoteContent;
  localStorage.setItem(STORAGE_KEYS.draftPrefix + state.file, editor.value);
  recordHistory({ forceSplit: true });
  updateGutter();
  updateCursorAndCount();
  updateStatusUI();
  handleEditLineCenter();
});

editor.addEventListener('input', (e) => {
  if (editHistory.isApplying) return;
  hideMobileHeaderOnTyping();
  state.dirty = editor.value !== state.remoteContent;
  localStorage.setItem(STORAGE_KEYS.draftPrefix + state.file, editor.value);
  recordHistory({ inputType: e.inputType || '' });
  updateGutter();
  updateCursorAndCount();
  updateStatusUI();
  handleEditLineCenter();
});

editor.addEventListener('blur', () => {
  setMobileHeaderHidden(false);
});

editor.addEventListener('scroll', () => {
  gutter.scrollTop = editor.scrollTop;
});

editor.addEventListener('focus', () => {
  updateCursorAndCount();
  syncSelectionTracking();
});
editor.addEventListener('click', () => {
  updateCursorAndCount();
  syncSelectionTracking();
});
editor.addEventListener('mouseup', syncSelectionTracking);
editor.addEventListener('keyup', () => {
  updateCursorAndCount();
  syncSelectionTracking();
});
document.addEventListener('selectionchange', () => {
  if (document.activeElement === editor || document.activeElement === proseEditor) {
    updateCursorAndCount();
    syncSelectionTracking();
  }
});

// ============================================================
// PROSE EDITOR EVENTS (Traditional Chinese Mode)
// ============================================================
function syncFromProse({ inputType = '', forceSplit = false } = {}) {
  normalizeProseDOM(proseEditor);
  editor.value = getProseText(proseEditor);
  state.dirty = editor.value !== state.remoteContent;
  localStorage.setItem(STORAGE_KEYS.draftPrefix + state.file, editor.value);
  recordHistory({ inputType, forceSplit });
  updateCursorAndCount();
  updateStatusUI();
  handleEditLineCenter();
}

proseEditor.addEventListener('compositionstart', () => {
  isComposing = true;
  hideMobileHeaderOnTyping();
});

proseEditor.addEventListener('compositionend', () => {
  isComposing = false;
  syncFromProse({ forceSplit: true });
});

proseEditor.addEventListener('input', (e) => {
  if (editHistory.isApplying || isComposing) return;
  hideMobileHeaderOnTyping();
  syncFromProse({ inputType: e.inputType || '' });
});

proseEditor.addEventListener('blur', () => {
  setMobileHeaderHidden(false);
});

proseEditor.addEventListener('paste', (e) => {
  e.preventDefault();
  const plain = (e.clipboardData || window.clipboardData)?.getData('text/plain') || '';
  insertPlainTextIntoProse(proseEditor, plain);
  syncFromProse({ inputType: 'insertFromPaste', forceSplit: true });
});

proseEditor.addEventListener('focus', () => {
  updateCursorAndCount();
  syncSelectionTracking();
});
proseEditor.addEventListener('click', () => {
  updateCursorAndCount();
  syncSelectionTracking();
});
proseEditor.addEventListener('mouseup', syncSelectionTracking);
proseEditor.addEventListener('keyup', () => {
  updateCursorAndCount();
  syncSelectionTracking();
});

proseEditor.addEventListener('keydown', (e) => {
  const mod = e.metaKey || e.ctrlKey;
  if (mod && !e.altKey) {
    const key = e.key.toLowerCase();
    if (key === 'z' && !e.shiftKey) {
      e.preventDefault();
      performUndo();
      return;
    }
    if ((key === 'z' && e.shiftKey) || (e.ctrlKey && !e.metaKey && key === 'y')) {
      e.preventDefault();
      performRedo();
      return;
    }
    // Block rich-text formatting shortcuts
    if (key === 'b' || key === 'i' || key === 'u') {
      e.preventDefault();
      return;
    }
  }
});

editor.addEventListener('keydown', (e) => {
  const mod = e.metaKey || e.ctrlKey;
  if (mod && !e.altKey) {
    const key = e.key.toLowerCase();
    if (key === 'z' && !e.shiftKey) {
      e.preventDefault();
      performUndo();
      return;
    }
    if ((key === 'z' && e.shiftKey) || (e.ctrlKey && !e.metaKey && key === 'y')) {
      e.preventDefault();
      performRedo();
      return;
    }
  }

  if (e.key === 'Tab') {
    e.preventDefault();
    const start = editor.selectionStart;
    const end = editor.selectionEnd;
    editor.value = editor.value.substring(0, start) + '  ' + editor.value.substring(end);
    editor.selectionStart = editor.selectionEnd = start + 2;
    state.dirty = editor.value !== state.remoteContent;
    localStorage.setItem(STORAGE_KEYS.draftPrefix + state.file, editor.value);
    recordHistory({ forceSplit: true });
    updateGutter();
    updateCursorAndCount();
    updateStatusUI();
    handleEditLineCenter();
  }
});

window.addEventListener('resize', () => {
  handleMobileViewportChange();
  syncLastCaretY();
});
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', () => {
    handleMobileViewportChange();
    syncLastCaretY();
  });
}

// Global shortcuts:
// Cmd/Ctrl+S: Push
// Cmd/Ctrl+Shift+M: Cycle theme
// Cmd/Ctrl+Shift+1/2/3/4: Direct jump to VSCode / AI Agent / Light / Dark
window.addEventListener('keydown', (e) => {
  const mod = e.metaKey || e.ctrlKey;
  if (!mod) return;

  if (!e.shiftKey && e.key.toLowerCase() === 's') {
    e.preventDefault();
    pushFile();
  } else if (e.shiftKey && e.key.toLowerCase() === 'm') {
    e.preventDefault();
    cycleTheme();
  } else if (e.shiftKey && ['1', '2', '3', '4'].includes(e.key)) {
    e.preventDefault();
    const target = THEME_ORDER[Number(e.key) - 1];
    applyTheme(target);
    showToast(`已切换主题：${THEME_LABELS[target]}`, 1400);
  }
});

// ============================================================
// BUTTON BINDINGS
// ============================================================
$('vscPullBtn').addEventListener('click', () => { fetchMeta(); pullFile(); });
$('actPullBtn').addEventListener('click', () => { fetchMeta(); pullFile(); });
$('aiPullBtn').addEventListener('click', () => { fetchMeta(); pullFile(); });
$('cleanPullBtn').addEventListener('click', () => { fetchMeta(); pullFile(); });

$('vscPushTopBtn').addEventListener('click', pushFile);
$('actPushBtn').addEventListener('click', pushFile);
$('vscBranchBtn').addEventListener('click', pushFile);
$('aiPushBtn').addEventListener('click', pushFile);

$('vscSyncStatus').addEventListener('click', () => (state.conflict ? pullFile() : pushFile()));
$('aiStatusBtn').addEventListener('click', () => (state.conflict ? pullFile() : pushFile()));
$('cleanStatusBtn').addEventListener('click', () => (state.conflict ? pullFile() : pushFile()));

// Undo / Redo buttons (preserve editor focus on click)
for (const btn of getUndoButtons()) {
  btn.addEventListener('mousedown', (e) => e.preventDefault());
  btn.addEventListener('click', performUndo);
}
for (const btn of getRedoButtons()) {
  btn.addEventListener('mousedown', (e) => e.preventDefault());
  btn.addEventListener('click', performRedo);
}

// Split window toggles
$('vscSplitToggleBtn').addEventListener('click', toggleVSCodeSplit);
$('vscSplitCloseBtn').addEventListener('click', toggleVSCodeSplit);
$('aiSplitToggleBtn').addEventListener('click', toggleAISplit);
$('aiSplitCloseBtn').addEventListener('click', toggleAISplit);

// Clean topbar filename rename trigger (desktop right-click / mobile long-press)
bindCleanRenameTrigger($('cleanFileName'), () => state.file);

// Light/Dark toggle ONLY in Clean theme
$('cleanThemeToggle').addEventListener('click', () => {
  applyTheme(state.theme === 'light' ? 'dark' : 'light');
});

// Typography popover (Font & Size ONLY, Clean theme)
const cleanTypoBtn = $('cleanTypoBtn');
const cleanTypoPopover = $('cleanTypoPopover');
if (cleanTypoBtn && cleanTypoPopover) {
  cleanTypoBtn.addEventListener('mousedown', (e) => e.preventDefault());
  cleanTypoBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    setTypoPopoverOpen(!typoPopoverOpen);
  });

  cleanTypoPopover.addEventListener('mousedown', (e) => e.preventDefault());
  cleanTypoPopover.addEventListener('click', (e) => e.stopPropagation());

  cleanTypoPopover.querySelectorAll('[data-clean-font]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.cleanFont = btn.getAttribute('data-clean-font');
      applyCleanTypography();
    });
  });

  $('cleanFontDecBtn')?.addEventListener('click', () => {
    state.cleanFontSize = clampTypoValue(
      state.cleanFontSize - TYPO_LIMITS.fontSize.step,
      TYPO_LIMITS.fontSize,
      state.cleanFontSize
    );
    applyCleanTypography();
  });
  $('cleanFontIncBtn')?.addEventListener('click', () => {
    state.cleanFontSize = clampTypoValue(
      state.cleanFontSize + TYPO_LIMITS.fontSize.step,
      TYPO_LIMITS.fontSize,
      state.cleanFontSize
    );
    applyCleanTypography();
  });

  $('cleanLetterDecBtn')?.addEventListener('click', () => {
    state.cleanLetterSpacing = clampTypoValue(
      state.cleanLetterSpacing - TYPO_LIMITS.letterSpacing.step,
      TYPO_LIMITS.letterSpacing,
      state.cleanLetterSpacing
    );
    applyCleanTypography();
  });
  $('cleanLetterIncBtn')?.addEventListener('click', () => {
    state.cleanLetterSpacing = clampTypoValue(
      state.cleanLetterSpacing + TYPO_LIMITS.letterSpacing.step,
      TYPO_LIMITS.letterSpacing,
      state.cleanLetterSpacing
    );
    applyCleanTypography();
  });

  $('cleanLineDecBtn')?.addEventListener('click', () => {
    state.cleanLineHeight = clampTypoValue(
      state.cleanLineHeight - TYPO_LIMITS.lineHeight.step,
      TYPO_LIMITS.lineHeight,
      state.cleanLineHeight
    );
    applyCleanTypography();
  });
  $('cleanLineIncBtn')?.addEventListener('click', () => {
    state.cleanLineHeight = clampTypoValue(
      state.cleanLineHeight + TYPO_LIMITS.lineHeight.step,
      TYPO_LIMITS.lineHeight,
      state.cleanLineHeight
    );
    applyCleanTypography();
  });

  $('cleanParaDecBtn')?.addEventListener('click', () => {
    state.cleanParaGap = clampTypoValue(
      state.cleanParaGap - TYPO_LIMITS.paraGap.step,
      TYPO_LIMITS.paraGap,
      state.cleanParaGap
    );
    applyCleanTypography();
  });
  $('cleanParaIncBtn')?.addEventListener('click', () => {
    state.cleanParaGap = clampTypoValue(
      state.cleanParaGap + TYPO_LIMITS.paraGap.step,
      TYPO_LIMITS.paraGap,
      state.cleanParaGap
    );
    applyCleanTypography();
  });

  $('cleanCenterToggle')?.addEventListener('change', (e) => {
    applyCenterScroll(e.target.checked);
  });
  $('cleanProseToggle')?.addEventListener('change', (e) => {
    applyProseMode(e.target.checked);
  });

  $('cleanTypoResetBtn')?.addEventListener('click', resetCleanTypography);

  document.addEventListener('click', () => {
    if (typoPopoverOpen) closeTypoPopover();
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && typoPopoverOpen) {
      closeTypoPopover();
    }
  });
}

// Mobile Clean header floating reveal dot (preserve editor focus on tap)
const cleanHeaderRevealBtn = $('cleanHeaderRevealBtn');
if (cleanHeaderRevealBtn) {
  cleanHeaderRevealBtn.addEventListener('mousedown', (e) => e.preventDefault());
  cleanHeaderRevealBtn.addEventListener('click', () => setMobileHeaderHidden(false));
}

// Settings & New File
$('actSettingsBtn').addEventListener('click', openSettings);
$('vscSettingsSideBtn').addEventListener('click', () => { closeMobileSidebar(); openSettings(); });
$('aiSettingsBtn').addEventListener('click', () => { closeMobileSidebar(); openSettings(); });
$('cleanSettingsBtn').addEventListener('click', openSettings);

$('vscNewFileBtn').addEventListener('click', createNewFile);
$('aiNewFileBtn').addEventListener('click', createNewFile);
$('cleanNewFileBtn').addEventListener('click', createNewFile);

window.addEventListener('beforeunload', (e) => {
  if (state.dirty) {
    e.preventDefault();
    e.returnValue = '';
  }
});

// ============================================================
// BOOTSTRAP
// ============================================================
const isAppleMobile =
  /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
if (
  window.navigator.standalone === true ||
  (isAppleMobile && window.matchMedia('(display-mode: standalone)').matches)
) {
  document.documentElement.classList.add('ios-standalone');
}

loadConfig();
applyTheme(state.theme);
applyCleanTypography({ save: false });
applyCenterScroll(state.centerScroll);
syncEditorViewMode({ preserveHistory: true });
resetHistory(editor.value);
updateGutter();
updateCursorAndCount();
updateStatusUI('idle');

if (state.token) {
  fetchFileList();
  fetchMeta();
  pullFile();
} else {
  openSettings();
}
