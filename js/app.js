import { listRepoFiles, getRepoFile, putRepoFile } from './github.js';
import {
  escapeHtml,
  buildVSCodeTree,
  DECOY_CODE_FILES,
  DECOY_AI_DIALOGS,
  renderHighlightedCode,
} from './decoys.js';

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
  draftPrefix: 'sw_draft_',
};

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
  dirty: false,
  busy: false,
  conflict: false,
  folderState: {},
  vscSplitOpen: window.innerWidth >= 1080,
  vscSplitFileId: DECOY_CODE_FILES[0].id,
  aiSplitOpen: window.innerWidth >= 1120,
  aiSplitDialogId: DECOY_AI_DIALOGS[0].id,
};

// ============================================================
// DOM REFS
// ============================================================
const $ = (id) => document.getElementById(id);
const editor = $('editor');
const gutter = $('gutter');
const fileListEl = $('fileList');
const sidebar = $('sidebar');
const sidebarOverlay = $('sidebarOverlay');
const settingsModal = $('settingsModal');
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

  // Update clean light/dark toggle button icon & label
  const cleanToggle = $('cleanThemeToggle');
  if (cleanToggle) {
    cleanToggle.textContent = state.theme === 'light' ? '☾ 暗色' : '☀ 明亮';
  }

  closeMobileSidebar();
  renderFileList();
  renderSplitPane();
  updateGutter();
  updateStatusUI();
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
  $('aiCharCount').textContent = `${chars} 字`;
  $('cleanCharCount').textContent = `${chars} 字`;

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
  $('cleanFileName').textContent = state.file;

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

  let label;
  let cnLabel;
  if (customText) {
    label = customText;
    cnLabel = customText;
  } else if (state.conflict) {
    label = '⚠ Conflict (点击拉取)';
    cnLabel = '⚠ 冲突 · 点击拉取';
  } else if (dirty) {
    label = '● Unsaved (⌘S)';
    cnLabel = '● 未保存 (⌘S)';
  } else {
    const now = new Date().toTimeString().slice(0, 5);
    label = `✓ Synced ${now}`;
    cnLabel = `✓ 已同步 ${now}`;
  }

  $('vscSyncStatus').textContent = label;
  aiStatusBtn.textContent = cnLabel;
  cleanStatusBtn.textContent = cnLabel;

  if (state.theme === 'vscode') {
    document.title = `${dirty ? '● ' : ''}${state.file} — ${state.repo} — Visual Studio Code`;
  } else if (state.theme === 'ai') {
    document.title = 'Agent Workspace';
  } else {
    document.title = `${dirty ? '● ' : ''}${state.file}`;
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

  html += `<div class="ai-side-label">Previous 7 Days (可分屏查看)</div>`;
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

function renderCleanFileList() {
  const files = state.files.length ? state.files : [state.file];
  fileListEl.innerHTML = files
    .map((name) => {
      const active = name === state.file ? 'active' : '';
      return `<div class="clean-file-item ${active}" data-real-file="${escapeHtml(name)}"><span>📄</span><span>${escapeHtml(name)}</span></div>`;
    })
    .join('');

  fileListEl.querySelectorAll('[data-real-file]').forEach((el) => {
    el.addEventListener('click', () => switchRealFile(el.getAttribute('data-real-file')));
  });
}

function switchRealFile(target) {
  closeMobileSidebar();
  if (!target || target === state.file) return;
  if (state.dirty && !confirm(`当前 ${state.file} 有未推送的改动，确定切换文件吗？（本地草稿已暂存）`)) {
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
}

function toggleAISplit() {
  state.aiSplitOpen = !state.aiSplitOpen;
  localStorage.setItem(STORAGE_KEYS.aiSplit, state.aiSplitOpen ? '1' : '0');
  renderSplitPane();
  renderAIThreads();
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
  updateStatusUI('Pulling...');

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
    state.dirty = false;

    updateGutter();
    updateCursorAndCount();
    renderFileList();

    if (result.notFound) {
      updateStatusUI('New file (⌘S 创建)');
      showToast(`新文件 ${state.file}，按 ⌘S 推送创建`);
    } else {
      localStorage.setItem(STORAGE_KEYS.draftPrefix + state.file, result.content);
      updateStatusUI();
      showToast(`已拉取最新 ${state.file}`, 1500);
    }
  } catch (err) {
    updateStatusUI('Pull Failed');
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
  updateStatusUI('Pushing...');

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
    updateStatusUI('Push Failed');
    showToast(err.message || '推送失败', 3500);
  } finally {
    state.busy = false;
  }
}

function createNewFile() {
  const name = prompt('输入新文件名（例如 ideas.md 或 chapter2.md）：', `note-${new Date().toISOString().slice(5, 10)}.md`);
  if (!name) return;
  const clean = name.trim().replace(/^\/+/, '');
  if (!clean) return;
  state.file = clean;
  localStorage.setItem(STORAGE_KEYS.file, clean);
  closeMobileSidebar();
  pullFile();
}

// ============================================================
// SETTINGS MODAL
// ============================================================
function openSettings() {
  $('cfgTheme').value = state.theme;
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

$('btnSaveSettings').addEventListener('click', () => {
  const theme = $('cfgTheme').value;
  const token = $('cfgToken').value.trim();
  const owner = $('cfgOwner').value.trim() || DEFAULTS.owner;
  const repo = $('cfgRepo').value.trim() || DEFAULTS.repo;
  const file = $('cfgFile').value.trim() || DEFAULTS.file;

  applyTheme(theme);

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
// EDITOR & KEYBOARD SHORTCUTS
// ============================================================
editor.addEventListener('input', () => {
  state.dirty = editor.value !== state.remoteContent;
  localStorage.setItem(STORAGE_KEYS.draftPrefix + state.file, editor.value);
  updateGutter();
  updateCursorAndCount();
  updateStatusUI();
});

editor.addEventListener('scroll', () => {
  gutter.scrollTop = editor.scrollTop;
});

editor.addEventListener('click', updateCursorAndCount);
editor.addEventListener('keyup', updateCursorAndCount);

editor.addEventListener('keydown', (e) => {
  if (e.key === 'Tab') {
    e.preventDefault();
    const start = editor.selectionStart;
    const end = editor.selectionEnd;
    editor.value = editor.value.substring(0, start) + '  ' + editor.value.substring(end);
    editor.selectionStart = editor.selectionEnd = start + 2;
    editor.dispatchEvent(new Event('input'));
  }
});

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
$('vscPullBtn').addEventListener('click', pullFile);
$('actPullBtn').addEventListener('click', pullFile);
$('aiPullBtn').addEventListener('click', pullFile);
$('cleanPullBtn').addEventListener('click', pullFile);

$('vscPushTopBtn').addEventListener('click', pushFile);
$('actPushBtn').addEventListener('click', pushFile);
$('vscBranchBtn').addEventListener('click', pushFile);
$('aiPushBtn').addEventListener('click', pushFile);

$('vscSyncStatus').addEventListener('click', () => (state.conflict ? pullFile() : pushFile()));
$('aiStatusBtn').addEventListener('click', () => (state.conflict ? pullFile() : pushFile()));
$('cleanStatusBtn').addEventListener('click', () => (state.conflict ? pullFile() : pushFile()));

// Split window toggles
$('vscSplitToggleBtn').addEventListener('click', toggleVSCodeSplit);
$('vscSplitCloseBtn').addEventListener('click', toggleVSCodeSplit);
$('aiSplitToggleBtn').addEventListener('click', toggleAISplit);
$('aiSplitCloseBtn').addEventListener('click', toggleAISplit);

// Light/Dark toggle ONLY in Clean theme
$('cleanThemeToggle').addEventListener('click', () => {
  applyTheme(state.theme === 'light' ? 'dark' : 'light');
});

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
loadConfig();
applyTheme(state.theme);
updateGutter();
updateCursorAndCount();
updateStatusUI('Idle');

if (state.token) {
  fetchFileList();
  pullFile();
} else {
  openSettings();
}
