import { createAbortScope } from '../shared/abort-scope';
import { apiBase } from './platform-adapter';
import { trialDocument } from './card-sdk';
import type { CardVersion, StreamProgress } from '../types';

export class GenerationError extends Error {
  reason?: string;

  constructor(message: string, reason?: string) {
    super(message);
    this.name = 'GenerationError';
    this.reason = reason;
  }
}

export class TrialFailedError extends Error {
  detail: string;
  failedHtml: string;

  constructor(detail: string, failedHtml: string) {
    super('新版试运行时出错：' + detail);
    this.name = 'TrialFailedError';
    this.detail = detail;
    this.failedHtml = failedHtml;
  }
}

function checkInlineScriptSyntax(html: string): string | null {
  const re = /<script\b[^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;
  let index = 0;
  while ((match = re.exec(html)) !== null) {
    index += 1;
    const code = match[1];
    if (!code || !code.trim()) continue;
    try {
      // Parse-only check (never invokes the function); gives real SyntaxError details on iOS WebKit instead of opaque "Script error."
      new Function(code);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return `脚本 #${index} 存在语法错误：${msg}`;
    }
  }
  return null;
}

function trial(html: string, signal: AbortSignal) {
  const syntaxError = checkInlineScriptSyntax(html);
  if (syntaxError) {
    return Promise.reject(new TrialFailedError(syntaxError, html));
  }
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const frame = document.createElement('iframe');
    frame.sandbox.add('allow-scripts');
    frame.style.cssText = 'position:fixed;left:-200vw;width:390px;height:650px;border:0';
    frame.inert = true;
    frame.srcdoc = trialDocument(html);
    const timer = setTimeout(() => finish(false, '页面启动超时（5 秒未就绪）'), 5000);
    function finish(ok: boolean, detail?: string) {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      window.removeEventListener('message', receive);
      frame.remove();
      if (ok) resolve();
      else if (signal.aborted) reject(signal.reason);
      else reject(new TrialFailedError(detail || '页面未能正常启动', html));
    }
    function abort() {
      finish(false);
    }
    function receive(event: MessageEvent) {
      if (event.source === frame.contentWindow && event.data?.trial) {
        finish(event.data.trial === 'ready', typeof event.data.error === 'string' ? event.data.error : undefined);
      }
    }
    signal.addEventListener('abort', abort);
    window.addEventListener('message', receive);
    document.body.appendChild(frame);
  });
}

type GeneratedCardPayload = {
  html: string;
  title: string;
  summary: string;
  nextSteps?: string[];
};

async function requestStreamGenerate(
  payload: Record<string, unknown>,
  signal: AbortSignal,
  onProgress: (p: StreamProgress) => void,
): Promise<GeneratedCardPayload> {
  const scope = createAbortScope([signal], 125000);
  try {
    const res = await fetch(apiBase() + 'ai/generate', {
      method: 'POST',
      signal: scope.signal,
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream, application/json',
      },
      body: JSON.stringify({ ...payload, stream: true }),
    });

    const contentType = res.headers.get('content-type') || '';
    if (!res.ok) {
      let message = '请求失败，请稍后重试。';
      let reason: string | undefined;
      try {
        const errData = await res.json();
        if (typeof errData?.error === 'string') message = errData.error;
        if (typeof errData?.reason === 'string') reason = errData.reason;
      } catch {}
      if (res.status === 401 || /student_identity_required/i.test(message)) {
        throw new GenerationError('学生登录状态已失效，请重新登录。', 'auth_required');
      }
      throw new GenerationError(message, reason);
    }

    if (!contentType.includes('text/event-stream') || !res.body) {
      return (await res.json()) as GeneratedCardPayload;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let currentEvent = 'message';
    let donePayload: GeneratedCardPayload | null = null;
    const errState: { value: { message: string; reason?: string } | null } = { value: null };

    const handleBlock = (block: string) => {
      const lines = block.split(/\r?\n/);
      let eventName = 'message';
      const dataLines: string[] = [];
      for (const raw of lines) {
        if (!raw || raw.startsWith(':')) continue;
        if (raw.startsWith('event:')) {
          eventName = raw.slice(6).trim();
        } else if (raw.startsWith('data:')) {
          dataLines.push(raw.slice(5).trim());
        }
      }
      if (!dataLines.length) return;
      currentEvent = eventName;
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(dataLines.join('\n'));
      } catch {
        return;
      }
      if (currentEvent === 'progress') {
        onProgress({
          stage: (parsed.stage as StreamProgress['stage']) || 'thinking',
          chars: Number(parsed.chars || 0),
          summaryPreview: typeof parsed.summaryPreview === 'string' ? parsed.summaryPreview : '',
        });
      } else if (currentEvent === 'done') {
        donePayload = parsed as unknown as GeneratedCardPayload;
      } else if (currentEvent === 'error') {
        errState.value = {
          message: typeof parsed.error === 'string' ? parsed.error : 'AI 暂时没有完成创作，请稍后重试。',
          reason: typeof parsed.reason === 'string' ? parsed.reason : undefined,
        };
      }
    };

    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let splitIdx = buffer.indexOf('\n\n');
        while (splitIdx !== -1) {
          handleBlock(buffer.slice(0, splitIdx));
          buffer = buffer.slice(splitIdx + 2);
          splitIdx = buffer.indexOf('\n\n');
        }
      }
      if (buffer.trim()) handleBlock(buffer);
    } finally {
      reader.releaseLock();
    }

    if (errState.value) throw new GenerationError(errState.value.message, errState.value.reason);
    if (!donePayload) throw new Error('连接提前中断，请重试。');
    return donePayload;
  } catch (error) {
    if (signal.aborted) throw signal.reason;
    if (scope.signal.aborted) throw new Error('等待超时，请尝试更小的改动再重试。');
    if (error instanceof TypeError || error instanceof SyntaxError) {
      throw new Error('没有收到工坊服务的回复，请检查网络和课件入口。');
    }
    throw error;
  } finally {
    scope.dispose();
  }
}

export async function generate(
  idea: string,
  base: CardVersion | undefined,
  signal: AbortSignal,
  onProgress: (p: StreamProgress) => void,
  onChecking: () => void,
  runtimeError?: string,
  forceFullHtml?: boolean,
) {
  const result = await requestStreamGenerate(
    {
      idea,
      base: base && { id: base.id, html: base.html },
      ...(runtimeError ? { runtimeError } : {}),
      ...(forceFullHtml ? { forceFullHtml: true } : {}),
    },
    signal,
    onProgress,
  );
  signal.throwIfAborted();
  onChecking();
  await trial(result.html, signal);
  return {
    ...result,
    prompt: idea,
    id: crypto.randomUUID(),
    createdAt: Date.now(),
  };
}
