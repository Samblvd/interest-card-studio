function config() {
  const apiKey = (process.env.OPENAI_API_KEY || process.env.DEEPSEEK_API_KEY || process.env.AI_API_KEY || '').trim();
  const baseUrl = (process.env.OPENAI_BASE_URL || process.env.DEEPSEEK_BASE_URL || process.env.AI_BASE_URL || 'https://api.deepseek.com/v1').replace(/\/+$/, '');
  const model = process.env.OPENAI_MODEL || process.env.DEEPSEEK_MODEL || process.env.AI_MODEL || 'deepseek-chat';
  if (!apiKey) throw Object.assign(new Error('model_not_configured'), { status: 503 });
  return { apiKey, baseUrl, model };
}

async function completionRequest({ messages, maxTokens = 8192, timeoutMs = 110000, signal }, stream) {
  const { apiKey, baseUrl, model } = config();
  const signals = [AbortSignal.timeout(timeoutMs)];
  if (signal) signals.push(signal);
  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ model, messages, max_tokens: maxTokens, ...(stream ? { stream: true } : {}) }),
    signal: AbortSignal.any(signals),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw Object.assign(new Error('provider_failed'), { status: response.status });
  }
  return response;
}

export async function chatCompletion(input) {
  const response = await completionRequest(input, false);
  const result = await response.json();
  const content = result?.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) {
    throw Object.assign(new Error('empty_model_response'), { status: 502 });
  }
  return { content };
}

export async function* chatCompletionStream(input) {
  const response = await completionRequest(input, true);
  if (!response.body) throw Object.assign(new Error('missing_model_stream'), { status: 502 });
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let data = [];
  let complete = false;
  function parseEvent() {
    const payload = data.join('\n');
    data = [];
    if (!payload) return '';
    if (payload === '[DONE]') { complete = true; return ''; }
    const parsed = JSON.parse(payload);
    if (parsed.error) throw Object.assign(new Error('provider_stream_failed'), { status: 502 });
    const content = parsed?.choices?.[0]?.delta?.content;
    return typeof content === 'string' ? content : '';
  }
  function line(value) {
    if (!value) return parseEvent();
    if (value.startsWith('data:')) data.push(value.slice(5).replace(/^ /, ''));
    return '';
  }
  try {
    while (!complete) {
      const { value, done } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      let end;
      while ((end = buffer.indexOf('\n')) >= 0) {
        const value = buffer.slice(0, end).replace(/\r$/, '');
        buffer = buffer.slice(end + 1);
        const content = line(value);
        if (content) yield content;
        if (complete) break;
      }
      if (done) {
        if (buffer) {
          const content = line(buffer.replace(/\r$/, ''));
          if (content) yield content;
        }
        const content = parseEvent();
        if (content) yield content;
        break;
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
