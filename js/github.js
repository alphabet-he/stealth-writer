// ============================================================
// UTF-8 <-> BASE64 HELPERS (Chinese-safe)
// ============================================================
export function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64ToUtf8(b64) {
  const clean = b64.replace(/\s/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

// ============================================================
// GITHUB CONTENTS API CLIENT
// ============================================================
function makeHeaders(token, extra = {}) {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    ...extra,
  };
}

function encodePath(path) {
  return path.split('/').map(encodeURIComponent).join('/');
}

export async function listRepoFiles({ token, owner, repo }) {
  const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/?t=${Date.now()}`;
  const res = await fetch(url, { headers: makeHeaders(token), cache: 'no-store' });
  if (!res.ok) return null;
  const items = await res.json();
  if (!Array.isArray(items)) return null;
  return items
    .filter((i) => i.type === 'file' && !i.name.startsWith('.'))
    .map((i) => i.name)
    .sort((a, b) => a.localeCompare(b));
}

export async function getRepoFile({ token, owner, repo, path }) {
  const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodePath(path)}?t=${Date.now()}`;
  const res = await fetch(url, { headers: makeHeaders(token), cache: 'no-store' });

  if (res.status === 404) {
    return { notFound: true, sha: null, content: '' };
  }
  if (res.status === 401 || res.status === 403) {
    throw new Error('Token 无效或无该仓库权限 (401/403)');
  }
  if (!res.ok) {
    throw new Error(`拉取失败 (HTTP ${res.status})`);
  }

  const data = await res.json();
  return {
    notFound: false,
    sha: data.sha || null,
    content: data.content ? base64ToUtf8(data.content) : '',
  };
}

export async function putRepoFile({ token, owner, repo, path, content, sha }) {
  const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encodePath(path)}`;
  const payload = {
    message: `sync: ${path} (${new Date().toLocaleString('zh-CN', { hour12: false })})`,
    content: utf8ToBase64(content),
  };
  if (sha) payload.sha = sha;

  const res = await fetch(url, {
    method: 'PUT',
    headers: makeHeaders(token, { 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });

  if (res.status === 409) {
    return { conflict: true, sha };
  }
  if (res.status === 401 || res.status === 403) {
    throw new Error('推送失败：Token 无写入权限 (401/403)');
  }
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(`推送失败 (${res.status}): ${errBody.message || ''}`);
  }

  const data = await res.json();
  return {
    conflict: false,
    sha: (data.content && data.content.sha) || sha,
  };
}
