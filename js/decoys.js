// ============================================================
// HTML ESCAPE & SINGLE-PASS SYNTAX HIGHLIGHTER (VSCode Dark+)
// ============================================================
export function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c]));
}

const LANG_PATTERNS = {
  ts: {
    regex: /(\/\/.*$|\/\*[\s\S]*?\*\/|`(?:\\.|[^`\\])*`|'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|\b(?:import|export|from|const|let|var|async|function|class|interface|type|private|public|readonly|new|typeof|void|true|false|null|undefined)\b|\b(?:if|else|return|try|catch|finally|throw|await|for|of|while|switch|case|break)\b|\b(?:Promise|Map|Error|Record|Date|RefreshResult|TokenPair|SessionStore|AuthConfig)\b|\b\d+(?:\.\d+)?\b|\b([a-zA-Z_]\w*)(?=\s*\())/gm,
    classify(m, fnName) {
      if (m.startsWith('//') || m.startsWith('/*')) return 'tok-cmt';
      if (m.startsWith("'") || m.startsWith('"') || m.startsWith('`')) return 'tok-str';
      if (/^\d/.test(m)) return 'tok-num';
      if (/^(if|else|return|try|catch|finally|throw|await|for|of|while|switch|case|break)$/.test(m)) return 'tok-ctrl';
      if (/^(import|export|from|const|let|var|async|function|class|interface|type|private|public|readonly|new|typeof|void|true|false|null|undefined)$/.test(m)) return 'tok-kw';
      if (/^(Promise|Map|Error|Record|Date|RefreshResult|TokenPair|SessionStore|AuthConfig)$/.test(m)) return 'tok-type';
      if (fnName) return 'tok-fn';
      return null;
    },
  },
  go: {
    regex: /(\/\/.*$|`[^`]*`|"(?:\\.|[^"\\])*"|\b(?:package|import|type|struct|interface|func|var|const|chan|map|nil|true|false|make|len|cap)\b|\b(?:if|else|for|range|return|select|case|default|defer|go|break|continue)\b|\b(?:context|error|string|int|int64|bool|time|sync|WorkerPool|Task|Result|WaitGroup|Mutex|Context|Duration)\b|\b\d+(?:\.\d+)?\b|\b([a-zA-Z_]\w*)(?=\s*\())/gm,
    classify(m, fnName) {
      if (m.startsWith('//')) return 'tok-cmt';
      if (m.startsWith('"') || m.startsWith('`')) return 'tok-str';
      if (/^\d/.test(m)) return 'tok-num';
      if (/^(if|else|for|range|return|select|case|default|defer|go|break|continue)$/.test(m)) return 'tok-ctrl';
      if (/^(package|import|type|struct|interface|func|var|const|chan|map|nil|true|false|make|len|cap)$/.test(m)) return 'tok-kw';
      if (/^(context|error|string|int|int64|bool|time|sync|WorkerPool|Task|Result|WaitGroup|Mutex|Context|Duration)$/.test(m)) return 'tok-type';
      if (fnName) return 'tok-fn';
      return null;
    },
  },
  yaml: {
    regex: /(#.*$|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|^\s*[\w.-]+(?=:)|\b(?:true|false|null)\b|\b\d+(?:m|Mi|Gi|s)?\b)/gm,
    classify(m) {
      if (m.startsWith('#')) return 'tok-cmt';
      if (m.startsWith('"') || m.startsWith("'")) return 'tok-str';
      if (/^\s*[\w.-]+$/.test(m) && !/^(true|false|null|\d)/.test(m.trim())) return 'tok-prop';
      if (/^(true|false|null)$/.test(m)) return 'tok-kw';
      if (/^\d/.test(m)) return 'tok-num';
      return null;
    },
  },
};

export function highlightLine(lang, line) {
  const spec = LANG_PATTERNS[lang];
  if (!spec) return escapeHtml(line);
  spec.regex.lastIndex = 0;

  let out = '';
  let lastIdx = 0;
  let match;
  while ((match = spec.regex.exec(line)) !== null) {
    if (match.index > lastIdx) {
      out += escapeHtml(line.slice(lastIdx, match.index));
    }
    const token = match[0];
    const cls = spec.classify(token, match[2]);
    if (cls) {
      out += `<span class="${cls}">${escapeHtml(token)}</span>`;
    } else {
      out += escapeHtml(token);
    }
    lastIdx = match.index + token.length;
  }
  if (lastIdx < line.length) {
    out += escapeHtml(line.slice(lastIdx));
  }
  return out || ' ';
}

export function renderHighlightedCode(lang, source) {
  const lines = source.split('\n');
  return lines
    .map((line, idx) => `<div class="code-line"><span class="code-ln">${idx + 1}</span><span class="code-src">${highlightLine(lang, line)}</span></div>`)
    .join('');
}

// ============================================================
// OPENABLE SYNTAX-HIGHLIGHTED DECOY FILES (VSCode Split Pane)
// ============================================================
export const DECOY_CODE_FILES = [
  {
    id: 'src/auth/token_refresh.ts',
    name: 'token_refresh.ts',
    badge: 'TS',
    badgeClass: 'badge-ts',
    lang: 'ts',
    content: `import { SessionStore, TokenPair } from './session_store';
import { logger } from '../../pkg/telemetry/logger';

export interface AuthConfig {
  endpoint: string;
  skewWindowMs: number;
  maxRetries: number;
}

export interface RefreshResult {
  accessToken: string;
  expiresAt: number;
  rotated: boolean;
}

/**
 * Single-flight OAuth token refresher.
 * Deduplicates concurrent 401 refresh bursts per session key.
 */
export class TokenRefreshCoordinator {
  private readonly inflight = new Map<string, Promise<RefreshResult>>();

  constructor(
    private readonly store: SessionStore,
    private readonly cfg: AuthConfig
  ) {}

  public async ensureFreshToken(sessionId: string): Promise<RefreshResult> {
    const cached = await this.store.get(sessionId);
    const now = Date.now();

    if (cached && cached.expiresAt - now > this.cfg.skewWindowMs) {
      return {
        accessToken: cached.accessToken,
        expiresAt: cached.expiresAt,
        rotated: false,
      };
    }

    const existing = this.inflight.get(sessionId);
    if (existing) {
      return existing;
    }

    const task = this.refreshWithBackoff(sessionId, cached?.refreshToken)
      .finally(() => {
        this.inflight.delete(sessionId);
      });

    this.inflight.set(sessionId, task);
    return task;
  }

  private async refreshWithBackoff(
    sessionId: string,
    refreshToken?: string
  ): Promise<RefreshResult> {
    if (!refreshToken) {
      throw new Error('Missing refresh token for session: ' + sessionId);
    }

    let lastErr: Error | null = null;
    for (let attempt = 1; attempt <= this.cfg.maxRetries; attempt++) {
      try {
        const pair = await this.requestTokenExchange(refreshToken);
        await this.store.save(sessionId, pair);
        return {
          accessToken: pair.accessToken,
          expiresAt: pair.expiresAt,
          rotated: true,
        };
      } catch (err) {
        lastErr = err as Error;
        logger.warn('token refresh retry', { sessionId, attempt });
        await sleep(Math.min(250 * 2 ** attempt, 2000));
      }
    }

    throw lastErr ?? new Error('Token refresh exhausted');
  }

  private async requestTokenExchange(refreshToken: string): Promise<TokenPair> {
    const res = await fetch(this.cfg.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ grant_type: 'refresh_token', refresh_token: refreshToken }),
    });

    if (!res.ok) {
      throw new Error('OAuth exchange failed with status ' + res.status);
    }
    return (await res.json()) as TokenPair;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}`,
  },
  {
    id: 'internal/worker/pool.go',
    name: 'pool.go',
    badge: 'GO',
    badgeClass: 'badge-go',
    lang: 'go',
    content: `package worker

import (
	"context"
	"errors"
	"sync"
	"time"
)

var ErrPoolClosed = errors.New("worker pool is closed")

type Task func(ctx context.Context) error

type WorkerPool struct {
	concurrency int
	queue       chan Task
	wg          sync.WaitGroup
	mu          sync.Mutex
	closed      bool
}

// NewPool creates a bounded goroutine pool with backpressure.
func NewPool(concurrency int, bufferSize int) *WorkerPool {
	if concurrency <= 0 {
		concurrency = 4
	}
	return &WorkerPool{
		concurrency: concurrency,
		queue:       make(chan Task, bufferSize),
	}
}

func (p *WorkerPool) Start(ctx context.Context) {
	for i := 0; i < p.concurrency; i++ {
		p.wg.Add(1)
		go p.runWorker(ctx, i)
	}
}

func (p *WorkerPool) Submit(ctx context.Context, task Task) error {
	p.mu.Lock()
	if p.closed {
		p.mu.Unlock()
		return ErrPoolClosed
	}
	p.mu.Unlock()

	select {
	case p.queue <- task:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (p *WorkerPool) runWorker(ctx context.Context, workerID int) {
	defer p.wg.Done()
	for {
		select {
		case <-ctx.Done():
			return
		case task, ok := <-p.queue:
			if !ok {
				return
			}
			_ = p.execWithTimeout(ctx, task, 15*time.Second)
		}
	}
}

func (p *WorkerPool) execWithTimeout(parent context.Context, task Task, limit time.Duration) error {
	ctx, cancel := context.WithTimeout(parent, limit)
	defer cancel()
	return task(ctx)
}

func (p *WorkerPool) Shutdown() {
	p.mu.Lock()
	if !p.closed {
		p.closed = true
		close(p.queue)
	}
	p.mu.Unlock()
	p.wg.Wait()
}`,
  },
  {
    id: 'deploy/k8s-deployment.yaml',
    name: 'k8s-deployment.yaml',
    badge: 'YML',
    badgeClass: 'badge-yaml',
    lang: 'yaml',
    content: `apiVersion: apps/v1
kind: Deployment
metadata:
  name: sync-gateway-api
  namespace: prod-core
  labels:
    app: sync-gateway
    tier: backend
spec:
  replicas: 4
  revisionHistoryLimit: 5
  strategy:
    type: RollingUpdate
    rollingUpdate:
      maxSurge: 1
      maxUnavailable: 0
  selector:
    matchLabels:
      app: sync-gateway
  template:
    metadata:
      labels:
        app: sync-gateway
    spec:
      terminationGracePeriodSeconds: 30
      containers:
        - name: gateway
          image: ghcr.io/core-infra/sync-gateway:v2.14.3
          ports:
            - containerPort: 8080
              name: http
          env:
            - name: GOMEMLIMIT
              value: "900MiB"
            - name: LOG_LEVEL
              value: "info"
          resources:
            requests:
              cpu: "250m"
              memory: "512Mi"
            limits:
              cpu: "1000m"
              memory: "1024Mi"
          readinessProbe:
            httpGet:
              path: /healthz
              port: 8080
            initialDelaySeconds: 5
            periodSeconds: 10`,
  },
];

// ============================================================
// VSCODE SIDEBAR FILE TREE (40+ realistic entries)
// ============================================================
export function buildVSCodeTree(realFiles) {
  const realNodes = (realFiles && realFiles.length ? realFiles : ['draft.md']).map((name) => ({
    type: 'real-file',
    name,
    path: name,
    badge: 'M↓',
    badgeClass: 'badge-md',
  }));

  return [
    {
      type: 'folder',
      id: 'folder-docs',
      name: 'docs',
      defaultOpen: true,
      children: [
        ...realNodes,
        { type: 'decoy', name: 'architecture-rfc.md', badge: 'M↓', badgeClass: 'badge-md' },
        { type: 'decoy', name: 'runbook-oncall.md', badge: 'M↓', badgeClass: 'badge-md' },
      ],
    },
    {
      type: 'folder',
      id: 'folder-src',
      name: 'src',
      defaultOpen: true,
      children: [
        {
          type: 'folder',
          id: 'folder-src-auth',
          name: 'auth',
          defaultOpen: true,
          children: [
            { type: 'openable', id: 'src/auth/token_refresh.ts', name: 'token_refresh.ts', badge: 'TS', badgeClass: 'badge-ts' },
            { type: 'decoy', name: 'jwt_verifier.ts', badge: 'TS', badgeClass: 'badge-ts' },
            { type: 'decoy', name: 'session_store.ts', badge: 'TS', badgeClass: 'badge-ts' },
            { type: 'decoy', name: 'rbac_guard.ts', badge: 'TS', badgeClass: 'badge-ts' },
          ],
        },
        {
          type: 'folder',
          id: 'folder-src-api',
          name: 'api',
          defaultOpen: true,
          children: [
            { type: 'decoy', name: 'router.ts', badge: 'TS', badgeClass: 'badge-ts' },
            { type: 'decoy', name: 'rate_limiter.ts', badge: 'TS', badgeClass: 'badge-ts' },
            { type: 'decoy', name: 'error_handler.ts', badge: 'TS', badgeClass: 'badge-ts' },
            { type: 'decoy', name: 'health_check.ts', badge: 'TS', badgeClass: 'badge-ts' },
          ],
        },
        {
          type: 'folder',
          id: 'folder-src-sync',
          name: 'sync',
          defaultOpen: false,
          children: [
            { type: 'decoy', name: 'conflict_resolver.ts', badge: 'TS', badgeClass: 'badge-ts' },
            { type: 'decoy', name: 'delta_encoder.ts', badge: 'TS', badgeClass: 'badge-ts' },
            { type: 'decoy', name: 'retry_queue.ts', badge: 'TS', badgeClass: 'badge-ts' },
            { type: 'decoy', name: 'etag_cache.ts', badge: 'TS', badgeClass: 'badge-ts' },
          ],
        },
      ],
    },
    {
      type: 'folder',
      id: 'folder-internal',
      name: 'internal',
      defaultOpen: true,
      children: [
        {
          type: 'folder',
          id: 'folder-internal-worker',
          name: 'worker',
          defaultOpen: true,
          children: [
            { type: 'openable', id: 'internal/worker/pool.go', name: 'pool.go', badge: 'GO', badgeClass: 'badge-go' },
            { type: 'decoy', name: 'scheduler.go', badge: 'GO', badgeClass: 'badge-go' },
            { type: 'decoy', name: 'metrics.go', badge: 'GO', badgeClass: 'badge-go' },
          ],
        },
        {
          type: 'folder',
          id: 'folder-internal-storage',
          name: 'storage',
          defaultOpen: true,
          children: [
            { type: 'decoy', name: 'wal_segment.go', badge: 'GO', badgeClass: 'badge-go' },
            { type: 'decoy', name: 'compactor.go', badge: 'GO', badgeClass: 'badge-go' },
            { type: 'decoy', name: 'snapshot_store.go', badge: 'GO', badgeClass: 'badge-go' },
            { type: 'decoy', name: 'index_btree.go', badge: 'GO', badgeClass: 'badge-go' },
          ],
        },
      ],
    },
    {
      type: 'folder',
      id: 'folder-pkg',
      name: 'pkg',
      defaultOpen: true,
      children: [
        {
          type: 'folder',
          id: 'folder-pkg-telemetry',
          name: 'telemetry',
          defaultOpen: true,
          children: [
            { type: 'decoy', name: 'tracer.go', badge: 'GO', badgeClass: 'badge-go' },
            { type: 'decoy', name: 'prometheus.go', badge: 'GO', badgeClass: 'badge-go' },
            { type: 'decoy', name: 'logger.go', badge: 'GO', badgeClass: 'badge-go' },
          ],
        },
      ],
    },
    {
      type: 'folder',
      id: 'folder-deploy',
      name: 'deploy',
      defaultOpen: true,
      children: [
        { type: 'openable', id: 'deploy/k8s-deployment.yaml', name: 'k8s-deployment.yaml', badge: 'YML', badgeClass: 'badge-yaml' },
        { type: 'decoy', name: 'helm-values.prod.yaml', badge: 'YML', badgeClass: 'badge-yaml' },
        { type: 'decoy', name: 'docker-compose.yml', badge: 'YML', badgeClass: 'badge-yaml' },
        { type: 'decoy', name: 'Dockerfile', badge: 'DK', badgeClass: 'badge-cfg' },
      ],
    },
    {
      type: 'folder',
      id: 'folder-tests',
      name: 'tests',
      defaultOpen: false,
      children: [
        { type: 'decoy', name: 'auth_refresh.spec.ts', badge: 'TS', badgeClass: 'badge-ts' },
        { type: 'decoy', name: 'worker_pool_test.go', badge: 'GO', badgeClass: 'badge-go' },
        { type: 'decoy', name: 'rate_limiter.spec.ts', badge: 'TS', badgeClass: 'badge-ts' },
        { type: 'decoy', name: 'e2e_sync.spec.ts', badge: 'TS', badgeClass: 'badge-ts' },
      ],
    },
    {
      type: 'folder',
      id: 'folder-scripts',
      name: 'scripts',
      defaultOpen: false,
      children: [
        { type: 'decoy', name: 'migrate_db.sh', badge: 'SH', badgeClass: 'badge-sh' },
        { type: 'decoy', name: 'bench_throughput.py', badge: 'PY', badgeClass: 'badge-py' },
        { type: 'decoy', name: 'gen_proto.sh', badge: 'SH', badgeClass: 'badge-sh' },
      ],
    },
    { type: 'decoy', name: 'package.json', badge: '{}', badgeClass: 'badge-json' },
    { type: 'decoy', name: 'tsconfig.json', badge: '{}', badgeClass: 'badge-json' },
    { type: 'decoy', name: 'go.mod', badge: 'GO', badgeClass: 'badge-go' },
    { type: 'decoy', name: 'go.sum', badge: 'GO', badgeClass: 'badge-cfg' },
    { type: 'decoy', name: 'Makefile', badge: 'MK', badgeClass: 'badge-cfg' },
    { type: 'decoy', name: '.env.example', badge: 'ENV', badgeClass: 'badge-cfg' },
    { type: 'decoy', name: '.gitignore', badge: 'GIT', badgeClass: 'badge-cfg' },
    { type: 'decoy', name: 'README.md', badge: 'M↓', badgeClass: 'badge-md' },
  ];
}

// ============================================================
// OPENABLE DECOY AI AGENT DIALOGS (AI Agent Split Pane)
// ============================================================
export const DECOY_AI_DIALOGS = [
  {
    id: 'dlg-oauth',
    title: 'Refactor OAuth token refresh',
    turns: [
      {
        user: '线上高峰期偶发 401 雪崩，排查下来是同一个 session 并发触发了多次 refresh_token 请求，老的 token 被提前轮换失效了。帮我看下怎么改成 single-flight？',
        tool: 'Read src/auth/token_refresh.ts · 2.1s',
        assistantHtml: `
          <p>核心问题是 <code>ensureFreshToken()</code> 没有对同 <code>sessionId</code> 的并发刷新做请求合并，导致第 2 个并发请求拿着已经作废的 <code>refresh_token</code> 去换新，触发服务端风控撤销整个会话。</p>
          <p>建议按以下三点改造：</p>
          <ul>
            <li>在 <code>TokenRefreshCoordinator</code> 内部维护一个 <code>inflight: Map&lt;string, Promise&lt;RefreshResult&gt;&gt;</code>。</li>
            <li>进入刷新分支前先查 <code>inflight.get(sessionId)</code>，命中则直接复用同一个 Promise。</li>
            <li>在 <code>finally</code> 中清理 key，确保失败后下次请求能重新触发退避重试。</li>
          </ul>
          <pre class="ai-demo-code">const existing = this.inflight.get(sessionId);
if (existing) return existing;

const task = this.refreshWithBackoff(sessionId, cached?.refreshToken)
  .finally(() => this.inflight.delete(sessionId));
this.inflight.set(sessionId, task);
return task;</pre>
        `,
      },
      {
        user: '多实例部署下，单机 Map 还是挡不住跨 Pod 并发，顺便给个最小改动的分布式防重思路。',
        tool: 'Analyzed Redis session_store.ts · 1.4s',
        assistantHtml: `
          <p>跨 Pod 不需要引入重型分布式锁，用 Redis <code>SET key val NX PX 5000</code> 配合 30 秒旧 token 宽限期（grace window）即可：</p>
          <ul>
            <li>拿到短锁的 Pod 执行真正的 OAuth Exchange 并写回新 <code>TokenPair</code>。</li>
            <li>未拿到锁的 Pod 轮询等待 150ms 后直接读 Redis 最新缓存，99% 场景下一次读取就能拿到新 token。</li>
          </ul>
        `,
      },
    ],
  },
  {
    id: 'dlg-oom',
    title: 'Debug k8s pod OOMKilled',
    turns: [
      {
        user: 'prod-core 里的 sync-gateway Pod 昨晚重启了 3 次，ExitCode 137 (OOMKilled)，但看 Grafana 的 Go Heap 监控峰值才 620Mi，container limit 是 1024Mi，为什么会 OOM？',
        tool: 'Inspected deploy/k8s-deployment.yaml & pprof · 1.8s',
        assistantHtml: `
          <p>这是典型的 <strong>Go GC 软上限未对齐容器 cgroup 内存限制</strong> + 瞬时尖刺分配问题：</p>
          <ul>
            <li>容器 <code>limits.memory</code> 是 <code>1024Mi</code>，但默认的 <code>GOGC=100</code> 会在 Live Heap 达到 500Mi 时允许堆增长到 ~1000Mi 才触发下一次 GC。</li>
            <li>再加上 Go Runtime 自身的栈空间、mspan 元数据以及 cgroup page cache，RSS 瞬间就会顶穿 1024Mi 触发内核 OOM Killer。</li>
          </ul>
          <p><strong>修复方案：</strong>在 Deployment 中显式注入 <code>GOMEMLIMIT=900MiB</code>，给 Runtime 留出 ~124MiB 的安全缓冲：</p>
          <pre class="ai-demo-code">env:
  - name: GOMEMLIMIT
    value: "900MiB"
resources:
  requests:
    memory: "512Mi"
  limits:
    memory: "1024Mi"</pre>
          <p>同时检查一下 <code>worker/pool.go</code> 的 <code>bufferSize</code>，避免上游突增时在 channel 中堆积过多未消费的大对象闭包。</p>
        `,
      },
      {
        user: '加完 GOMEMLIMIT 会不会导致临近上限时 GC 抖动把 CPU 打满？',
        tool: 'Checked Go 1.22 GC guide · 0.9s',
        assistantHtml: `
          <p>Go Runtime 内置了 GC CPU 占用保护（默认限制 GC 最多消耗 50% CPU 窗口），不会出现完全卡死；只要把 <code>GOMEMLIMIT</code> 设在正常业务峰值（620Mi）之上且低于容器硬上限（1024Mi），平时几乎不会额外触发 GC，只在突刺流量下救命。</p>
        `,
      },
    ],
  },
];
