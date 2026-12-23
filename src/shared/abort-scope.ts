export type AbortScope = { signal: AbortSignal; dispose: () => void };

/** A request owns its fallback listeners/timer; completion must release the scope. */
export function createAbortScope(signals: readonly AbortSignal[], timeoutMs?: number): AbortScope {
  const cleanups: Array<() => void> = [];
  const dispose = () => { for (const cleanup of cleanups.splice(0)) cleanup(); };
  const sources = [...new Set(signals)];
  if (timeoutMs !== undefined) {
    const timeout = new AbortController();
    const timeoutError = () => new DOMException('The operation timed out', 'TimeoutError');
    if (typeof AbortSignal.timeout === 'function') {
      const native = AbortSignal.timeout(timeoutMs);
      // Chrome 103–123 has timeout(), but reports AbortError instead of TimeoutError.
      const abort = () => timeout.abort(native.reason?.name === 'TimeoutError' ? native.reason : timeoutError());
      if (native.aborted) abort();
      else {
        native.addEventListener('abort', abort, { once: true });
        cleanups.push(() => native.removeEventListener('abort', abort));
      }
    } else {
      if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 0 || timeoutMs > 2_147_483_647) {
        throw new RangeError('Invalid abort timeout');
      }
      const timer = setTimeout(() => timeout.abort(timeoutError()), timeoutMs);
      cleanups.push(() => clearTimeout(timer));
    }
    sources.push(timeout.signal);
  }

  let signal: AbortSignal;
  if (sources.length === 1) signal = sources[0];
  else if (typeof AbortSignal.any === 'function') signal = AbortSignal.any(sources);
  else {
    const controller = new AbortController();
    signal = controller.signal;
    const aborted = sources.find(source => source.aborted);
    if (aborted) controller.abort(aborted.reason);
    else for (const source of sources) {
      const abort = () => controller.abort(source.reason);
      source.addEventListener('abort', abort, { once: true });
      cleanups.push(() => source.removeEventListener('abort', abort));
    }
  }
  if (signal.aborted) dispose();
  else {
    signal.addEventListener('abort', dispose, { once: true });
    cleanups.push(() => signal.removeEventListener('abort', dispose));
  }
  return { signal, dispose };
}
