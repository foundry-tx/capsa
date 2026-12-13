'use strict';
// Text AI for summaries and tags, behind one small interface so Capsa works the same with any of them, or with none:
//   off        nothing is sent anywhere; Capsa's own (rule-based) summaries and tags are used
//   ollama     a model running on this computer through Ollama (free, local, nothing leaves the machine)
//   anthropic  Claude, with the user's own API key (optional; the item's text is sent to Anthropic)
//   auto       Ollama if it is running, otherwise Claude if a key was saved, otherwise off
// Every provider returns { ok, summary, tags } or { ok: false, error, off? }. Nothing here throws.

const OLLAMA = 'http://127.0.0.1:11434';
const PROMPT = (title, text) => `Summarize this saved item in at most two sentences and give 3-6 short lowercase tags. Reply with JSON only: {"summary":"...","tags":["..."]}\n\nTitle: ${title}\n\n${String(text || '').slice(0, 6000)}`;

function parseReply(text) {
  const m = String(text || '').match(/\{[\s\S]*\}/);
  if (!m) throw new Error('The model did not answer in the expected format.');
  const out = JSON.parse(m[0]);
  const tags = (Array.isArray(out.tags) ? out.tags : []).map((t) => String(t).toLowerCase().trim().slice(0, 40)).filter(Boolean).slice(0, 6);
  return { ok: true, summary: String(out.summary || '').slice(0, 600), tags, _raw: m[0] };
}
const withTimeout = (ms) => AbortSignal.timeout(ms);

// Models Ollama has installed, or null when Ollama is not running.
async function ollamaModels(fetchFn) {
  try {
    const r = await fetchFn(`${OLLAMA}/api/tags`, { signal: withTimeout(1500) });
    if (!r.ok) return null;
    return ((await r.json()).models || []).map((m) => String(m.name || m.model || '')).filter(Boolean);
  } catch { return null; }
}
// The model to use: the one chosen in Settings if it is installed, otherwise the first installed general-purpose model.
function pickModel(models, wanted) {
  if (wanted && models.includes(wanted)) return wanted;
  const text = models.filter((n) => !/embed|minilm|bge|nomic|clip|whisper/i.test(n));
  return text.find((n) => /qwen|gemma|llama|mistral|phi/i.test(n)) || text[0] || null;
}

const providers = {
  off: { async enrich() { return { ok: false, off: true, error: 'AI summaries are switched off.' }; } },
  ollama: {
    async enrich(env, item) {
      const models = await ollamaModels(env.fetch);
      if (!models) return { ok: false, error: 'Ollama is not running on this computer.' };
      const model = pickModel(models, env.ollamaModel);
      if (!model) return { ok: false, error: 'Ollama has no text model installed yet (for example: ollama pull qwen2.5:3b).' };
      try {
        const r = await env.fetch(`${OLLAMA}/api/generate`, { method: 'POST', headers: { 'content-type': 'application/json' }, signal: withTimeout(120000),
          body: JSON.stringify({ model, prompt: PROMPT(item.title, item.text), stream: false, format: 'json', options: { temperature: 0.2 } }) });
        if (!r.ok) return { ok: false, error: `Ollama answered HTTP ${r.status}` };
        const { _raw, ...out } = parseReply((await r.json()).response); return { ...out, provider: 'ollama', model };
      } catch (e) { return { ok: false, error: String(e.message || e) }; }
    },
  },
  anthropic: {
    async enrich(env, item) {
      const key = env.key && env.key();
      if (!key) return { ok: false, error: 'Add an API key in Settings first.' };
      try {
        const r = await env.fetch('https://api.anthropic.com/v1/messages', { method: 'POST', signal: withTimeout(60000),
          headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
          body: JSON.stringify({ model: 'claude-haiku-5-5', max_tokens: 300, messages: [{ role: 'user', content: PROMPT(item.title, item.text) }] }) });
        const j = await r.json();
        if (!r.ok) return { ok: false, error: (j.error && j.error.message) || `HTTP ${r.status}` };
        const { _raw, ...out } = parseReply(j.content && j.content[0] && j.content[0].text); return { ...out, provider: 'anthropic' };
      } catch (e) { return { ok: false, error: String(e.message || e) }; }
    },
  },
};

// Pictures are described only by a local vision model through Ollama; they are never sent to a paid service.
const VISION = /llava|bakllava|vision|moondream|minicpm-v|qwen[\d.]*-?vl|gemma3|gemma4|granite3\.2-vision|smolvlm|florence/i;
const visionModel = (models, wanted) => (wanted && models.includes(wanted) && VISION.test(wanted) ? wanted : models.find((n) => VISION.test(n) && !/embed/i.test(n)) || null);
const IMAGE_PROMPT = 'Describe this picture for a personal library. Reply with JSON only: {"summary":"one short sentence","tags":["3-8 short lowercase tags"],"objects":["main things visible"],"text":"any readable text, or empty"}';
async function describeImage(env, { image }) {
  if (env.provider === 'off' || env.provider === 'anthropic') return { ok: false, off: true, error: 'Picture descriptions use a local model only.' };
  if (typeof image !== 'string' || !/^[A-Za-z0-9+/=]+$/.test(image) || image.length > 8e6) return { ok: false, error: 'Not a picture.' };
  const models = await ollamaModels(env.fetch);
  if (!models) return { ok: false, off: true, error: 'Ollama is not running on this computer.' };
  const model = visionModel(models, env.visionModel);
  if (!model) return { ok: false, off: true, error: 'No local vision model is installed.' };
  try {
    const r = await env.fetch(`${OLLAMA}/api/generate`, { method: 'POST', headers: { 'content-type': 'application/json' }, signal: withTimeout(180000),
      body: JSON.stringify({ model, prompt: IMAGE_PROMPT, images: [image], stream: false, format: 'json', options: { temperature: 0.1 } }) });
    if (!r.ok) return { ok: false, error: `Ollama answered HTTP ${r.status}` };
    const base = parseReply((await r.json()).response), raw = JSON.parse(String(base._raw || '{}'));
    const list = (v) => (Array.isArray(v) ? v : []).map((t) => String(t).toLowerCase().trim().slice(0, 40)).filter(Boolean).slice(0, 10);
    delete base._raw;
    return { ...base, objects: list(raw.objects), text: typeof raw.text === 'string' ? raw.text.slice(0, 4000) : '', provider: 'ollama', model };
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
}

// env: { fetch, provider: 'auto' | 'off' | 'ollama' | 'anthropic', hasKey: bool, key: () => string, ollamaModel }
async function enrich(env, item) {
  let p = providers[env.provider] ? env.provider : 'auto';
  if (p === 'auto') p = (await ollamaModels(env.fetch)) ? 'ollama' : env.hasKey ? 'anthropic' : 'off';
  return providers[p].enrich(env, item);
}
async function status(env) {
  const models = await ollamaModels(env.fetch);
  const active = env.provider === 'off' ? 'off' : env.provider === 'ollama' ? 'ollama' : env.provider === 'anthropic' ? 'anthropic' : models ? 'ollama' : env.hasKey ? 'anthropic' : 'off';
  return { provider: env.provider || 'auto', active, ollama: !!models, models: models || [], model: models ? pickModel(models, env.ollamaModel) : null,
    vision: models && env.provider !== 'off' && env.provider !== 'anthropic' ? visionModel(models, env.visionModel) : null };
}

module.exports = { enrich, status, describeImage, parseReply, pickModel, visionModel, OLLAMA };
