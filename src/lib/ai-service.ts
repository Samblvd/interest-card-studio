import { request } from './platform-adapter';
import { trialDocument } from './card-sdk';
import type { CardVersion } from '../types';

function trial(html: string, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const frame = document.createElement('iframe');
    frame.sandbox.add('allow-scripts');
    frame.style.cssText = 'position:fixed;left:-200vw;width:390px;height:650px;border:0';
    frame.inert = true;
    frame.srcdoc = trialDocument(html);
    const timer = setTimeout(() => finish(false), 5000);
    function finish(ok: boolean) {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      window.removeEventListener('message', receive);
      frame.remove();
      if (ok) resolve();
      else reject(signal.reason ?? new Error('新版启动失败，请重试或简化这次改动。'));
    }
    function abort() { finish(false); }
    function receive(event: MessageEvent) {
      if (event.source === frame.contentWindow && event.data?.trial) finish(event.data.trial === 'ready');
    }
    signal.addEventListener('abort', abort);
    window.addEventListener('message', receive);
    document.body.appendChild(frame);
  });
}

export async function generate(idea: string, base: CardVersion | undefined, signal: AbortSignal, checking: () => void) {
  const result = await request<Pick<CardVersion, 'html' | 'title' | 'summary'>>('ai/generate', {
    idea, base: base && { id: base.id, html: base.html },
  }, signal);
  signal.throwIfAborted();
  checking();
  await trial(result.html, signal);
  return { ...result, prompt: idea, id: crypto.randomUUID() };
}
