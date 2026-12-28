/**
 * Brain module — Chrome Built-in AI (Gemini Nano) + Bring Your Own (OpenAI-compatible API).
 */

export const MODEL_PRESETS = {
  'chrome-ai':  {id: 'chrome-ai', label: 'Chrome Built-in AI (Gemini Nano)', builtin: true},
  'byo-openai': {id: 'remote-openai', label: 'Bring Your Own (OpenAI-compatible API)', remote: true},
};

const IDB_NAME = 'brain';
const IDB_STORE = 'config';

let _activeModelId = null;
const _statusFns = new Set();

export function onBrainStatus(fn) { _statusFns.add(fn); return () => _statusFns.delete(fn); }
export function isBrainReady() { return _activeModelId !== null; }
export function getActiveModelId() { return _activeModelId; }

function _normalizeId(modelId) {
  if (modelId === 'remote-openai' || modelId === 'byo-openai') return 'remote-openai';
  return 'chrome-ai';
}

function _normalizeChatEndpoint(raw) {
  const trimmed = String(raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (trimmed.endsWith('/chat/completions')) return trimmed;
  if (trimmed.endsWith('/v1')) return `${trimmed}/chat/completions`;
  return trimmed;
}

export async function loadModel(modelId, options = {}) {
  const id = _normalizeId(modelId);
  if (id === 'chrome-ai') {
    _activeModelId = 'chrome-ai';
    const avail = await checkChromeAIAvailability(options);
    if (avail === 'unavailable') {
      throw new Error('Chrome Built-in AI (Gemini Nano) is unavailable on this device. ' + _CHROME_AI_HELP);
    }
    if (avail === 'downloadable' || avail === 'downloading') {
      _status('Downloading / initializing Gemini Nano in Chrome...');
      await downloadModel('chrome-ai', options);
      return;
    }
    _status('Gemini Nano ready');
    return;
  }

  const endpoint = _normalizeChatEndpoint(localStorage.getItem('brain-byo-endpoint'));
  const modelName = (localStorage.getItem('brain-byo-model') || '').trim();
  if (!endpoint) throw new Error('Enter your OpenAI-compatible API endpoint URL first.');
  if (!modelName) throw new Error('Enter a model name for your API endpoint first.');
  _activeModelId = 'remote-openai';
  _status('Custom API ready');
}

export async function brain(textOrImage, modelId, options = {}) {
  const id = _normalizeId(modelId || _activeModelId || await getSavedModelId());
  _activeModelId = id;
  if (id === 'remote-openai') {
    return _brainOpenAI(textOrImage, options);
  }
  return _brainChromeAI(textOrImage, options);
}

export async function embed(textOrTexts, modelId, options = {}) {
  const raw = (localStorage.getItem('brain-byo-endpoint') || '').trim().replace(/\/+$/, '');
  const key = (localStorage.getItem('brain-byo-key') || '').trim();
  const model = (options.embedModel || localStorage.getItem('brain-byo-embed-model') || '').trim();
  if (raw && model) {
    const embedUrl = raw.endsWith('/chat/completions')
      ? raw.replace(/\/chat\/completions$/, '/embeddings')
      : raw.endsWith('/v1')
        ? `${raw}/embeddings`
        : `${raw}/embeddings`;
    const headers = {'Content-Type': 'application/json'};
    if (key) headers.Authorization = `Bearer ${key}`;
    const resp = await fetch(embedUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({model, input: textOrTexts}),
    });
    if (!resp.ok) throw new Error(`Embeddings API error: ${resp.status}`);
    const data = await resp.json();
    const vectors = (data.data || []).map((d) => d.embedding);
    return Array.isArray(textOrTexts) ? vectors : vectors[0];
  }
  throw new Error('Local browser embeddings are not bundled in this build. Configure an OpenAI-compatible embeddings model instead.');
}

async function _brainOpenAI(textOrImage, options = {}) {
  _status('Calling your API endpoint...');
  const endpoint = _normalizeChatEndpoint(localStorage.getItem('brain-byo-endpoint'));
  const modelName = (localStorage.getItem('brain-byo-model') || '').trim();
  const apiKey = (localStorage.getItem('brain-byo-key') || '').trim();

  if (!endpoint) throw new Error('API endpoint URL is missing.');
  if (!modelName) throw new Error('Model name is missing.');

  const isMessagesArray = Array.isArray(textOrImage);
  let messages;
  if (isMessagesArray) {
    messages = textOrImage;
  } else if (textOrImage && typeof textOrImage === 'object' && textOrImage.type !== undefined) {
    const resizedBlob = await _resizeImageIfNeeded(textOrImage);
    const base64 = await _blobToBase64(resizedBlob);
    messages = [{
      role: 'user',
      content: [
        {type: 'text', text: options.prompt || 'Analyze this document and extract parameters as JSON.'},
        {type: 'image_url', image_url: {url: `data:image/jpeg;base64,${base64}`}},
      ],
    }];
  } else {
    const text = typeof textOrImage === 'string' ? textOrImage : String(textOrImage ?? '');
    messages = [];
    if (options.systemPrompt) messages.push({role: 'system', content: options.systemPrompt});
    messages.push({role: 'user', content: text});
  }

  const headers = {'Content-Type': 'application/json'};
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  try {
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: modelName,
        messages,
        stream: false,
        ...(options.temperature !== undefined ? {temperature: options.temperature} : {}),
        ...(options.top_p !== undefined ? {top_p: options.top_p} : {}),
        ...(options.max_new_tokens !== undefined ? {max_tokens: options.max_new_tokens} : {}),
      }),
    });
    if (!resp.ok) {
      const detail = await resp.text().catch(() => '');
      throw new Error(`API error ${resp.status}${detail ? `: ${detail.slice(0, 160)}` : ''}`);
    }
    const data = await resp.json();
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content !== 'string') throw new Error('Unexpected response format from OpenAI-compatible endpoint.');
    _status('Ready');
    return content;
  } catch (err) {
    _status(`Error: ${err.message}`);
    throw err;
  }
}

// Chrome's Prompt API: global `LanguageModel` (Chrome 148+ on web, 138+ in extensions).
function _getChromeLanguageModel() {
  if (typeof LanguageModel !== 'undefined') return LanguageModel;
  if (typeof window !== 'undefined' && window.ai?.languageModel) return window.ai.languageModel;
  return null;
}

const _IN_EXTENSION = typeof chrome !== 'undefined' && !!chrome.runtime?.id;

function _chromeModelOptions(options = {}, {image = false} = {}) {
  const languages = options.languages || ['en'];
  return {
    expectedInputs: [{type: 'text', languages}, ...(image ? [{type: 'image'}] : [])],
    expectedOutputs: [{type: 'text', languages}],
  };
}

function _chromeSessionOptions(options = {}, flags = {}) {
  const o = _chromeModelOptions(options, flags);
  if (options.systemPrompt) o.initialPrompts = [{role: 'system', content: options.systemPrompt}];
  if (_IN_EXTENSION && options.temperature !== undefined && options.topK !== undefined) {
    o.temperature = options.temperature;
    o.topK = options.topK;
  }
  if (options.samplingMode) o.samplingMode = options.samplingMode;
  return o;
}

const _AVAILABILITY = {readily: 'available', 'after-download': 'downloadable', no: 'unavailable'};

export async function checkChromeAIAvailability(options = {}) {
  const lm = _getChromeLanguageModel();
  if (!lm) return 'unavailable';
  try {
    if (typeof lm.availability === 'function') {
      const r = await lm.availability(_chromeModelOptions(options, {image: !!options.image}));
      return _AVAILABILITY[r] ?? r;
    }
    if (typeof lm.capabilities === 'function') {
      const caps = await lm.capabilities();
      return _AVAILABILITY[caps.available] ?? caps.available;
    }
  } catch (e) {
    console.warn('[Brain] Failed to check Chrome AI availability:', e);
  }
  return 'unavailable';
}

export async function diagnoseChromeAI() {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const d = {
    chrome: +(ua.match(/Chrome\/(\d+)/)?.[1] || 0) || null,
    vendor: /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : (typeof navigator !== 'undefined' && navigator.brave) ? 'Brave' : 'Chrome',
    mobile: /Android|iPhone|iPad/.test(ua),
    secureContext: typeof isSecureContext !== 'undefined' ? isSecureContext : null,
    hasApi: typeof LanguageModel !== 'undefined',
    results: {},
  };
  if (d.hasApi) {
    const variants = {
      'no options': undefined,
      'text/en': _chromeModelOptions({}),
      'text+image/en': _chromeModelOptions({}, {image: true}),
    };
    for (const [name, opts] of Object.entries(variants)) {
      try { d.results[name] = await LanguageModel.availability(opts); }
      catch (e) { d.results[name] = `error ${e.name}: ${e.message}`; }
    }
  }
  const vals = Object.values(d.results);
  if (d.mobile) d.hint = 'Mobile browsers are not supported (desktop Chrome only).';
  else if (!d.hasApi && d.secureContext === false) d.hint = 'The Prompt API needs a secure context: open the page via https:// or http://localhost.';
  else if (!d.hasApi && d.chrome && d.chrome < 148) d.hint = `Chrome ${d.chrome} is too old: the Prompt API for web pages needs Chrome 148+. Update Chrome.`;
  else if (!d.hasApi) d.hint = `LanguageModel is not defined in this ${d.vendor}${d.chrome ? ' ' + d.chrome : ''}. Use desktop Google Chrome 148+ in a top-level tab.`;
  else if (vals.some((v) => v === 'available' || v === 'downloadable' || v === 'downloading') && vals.includes('unavailable'))
    d.hint = 'Chrome supports the model, but not with these input/output options. Details in console.';
  else if (vals.every((v) => v === 'unavailable'))
    d.hint = 'Chrome reports this device cannot run Gemini Nano (needs >4 GB VRAM or 16 GB RAM + 4 cores, ~22 GB free disk, unmetered connection). See chrome://on-device-internals.';
  else if (vals.every((v) => v === 'available' || v === 'downloadable' || v === 'downloading'))
    d.hint = 'Chrome reports the model is usable here (status: ' + vals[0] + ').';
  else d.hint = 'Unexpected availability result; see the console.';
  return d;
}

const _CHROME_AI_HELP = 'Needs desktop Chrome 148+, an unmetered connection for the first download, ~22 GB free disk and >4 GB VRAM (or 16 GB RAM + 4 cores). Check chrome://on-device-internals.';

async function _brainChromeAI(textOrImage, options = {}) {
  _status('Checking Chrome Built-in AI...');
  const lm = _getChromeLanguageModel();
  if (!lm) throw new Error('Chrome Built-in AI (Gemini Nano) is not available in this browser. ' + _CHROME_AI_HELP);

  const isImage = textOrImage instanceof Blob;
  const availability = await checkChromeAIAvailability({...options, image: isImage});
  if (availability === 'unavailable') {
    throw new Error('Chrome Built-in AI is unavailable on this device. ' + _CHROME_AI_HELP);
  }

  _status('Thinking with Gemini Nano...');
  const sessionOptions = _chromeSessionOptions(options, {image: isImage});
  sessionOptions.monitor = (m) => {
    m.addEventListener('downloadprogress', (e) => {
      const pct = e.total ? Math.round((e.loaded / e.total) * 100) : Math.round(e.loaded * 100);
      _status(`Downloading Gemini Nano: ${pct}%`, pct);
    });
  };

  const session = await lm.create(sessionOptions);
  try {
    if (isImage) {
      try {
        const result = await session.prompt([{
          role: 'user',
          content: [
            {type: 'text', value: options.prompt || 'Analyze this document.'},
            {type: 'image', value: textOrImage},
          ],
        }]);
        _status('Ready');
        return result;
      } catch (imgErr) {
        throw new Error('Image input failed in this Chrome version: ' + imgErr.message);
      }
    }
    let promptText = typeof textOrImage === 'string' ? textOrImage : '';
    if (Array.isArray(textOrImage)) {
      promptText = textOrImage.map((m) => `${m.role === 'user' ? 'User' : m.role === 'assistant' ? 'Assistant' : 'System'}: ${m.content}`).join('\n');
    }
    const result = await session.prompt(promptText);
    _status('Ready');
    return result;
  } finally {
    session.destroy?.();
  }
}

export async function downloadModel(modelId, options = {}) {
  if (_normalizeId(modelId) !== 'chrome-ai') return;
  const lm = _getChromeLanguageModel();
  if (!lm) throw new Error('Chrome Built-in AI is not available in this browser. ' + _CHROME_AI_HELP);
  _status('Preparing Gemini Nano...', 0);
  const session = await lm.create({
    ..._chromeModelOptions(options),
    monitor(m) {
      m.addEventListener('downloadprogress', (e) => {
        const pct = e.total ? Math.round((e.loaded / e.total) * 100) : Math.round(e.loaded * 100);
        _status(`Downloading Gemini Nano: ${pct}%`, pct);
      });
    },
  });
  await session.prompt('Warm up');
  session.destroy?.();
  _status('Gemini Nano is ready!');
}

export async function hasLocalModel(modelId) {
  const id = _normalizeId(modelId);
  if (id === 'remote-openai') {
    return Boolean(
      (localStorage.getItem('brain-byo-endpoint') || '').trim() &&
      (localStorage.getItem('brain-byo-model') || '').trim(),
    );
  }
  const avail = await checkChromeAIAvailability();
  return avail === 'available';
}

export async function pickRootDirectory() {
  throw new Error('Local model folders are not used in this build.');
}

export function getGpuPreference() { return false; }
export function saveGpuPreference() {}

export function resetBrain() {
  _activeModelId = null;
}

export async function clearBrainCache() {
  resetBrain();
  _status('Brain state reset');
}

export async function getSavedModelId() {
  const saved = await _idbGet('selected-model');
  return saved === 'remote-openai' ? 'remote-openai' : 'chrome-ai';
}

export async function saveSelectedModelId(id) {
  await _idbPut('selected-model', _normalizeId(id));
}

function _status(msg, progress) { for (const fn of _statusFns) fn(msg, progress); }

const _db = () => new Promise((res, rej) => {
  const r = indexedDB.open(IDB_NAME, 2);
  r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(IDB_STORE)) r.result.createObjectStore(IDB_STORE); };
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});

async function _idbPut(k, v) {
  const db = await _db();
  const tx = db.transaction(IDB_STORE, 'readwrite');
  tx.objectStore(IDB_STORE).put(v, k);
}

async function _idbGet(key) {
  return new Promise((resolve) => {
    const timeout = setTimeout(() => resolve(null), 2000);
    const req = indexedDB.open(IDB_NAME, 2);
    req.onupgradeneeded = (e) => { if (!e.target.result.objectStoreNames.contains(IDB_STORE)) e.target.result.createObjectStore(IDB_STORE); };
    req.onsuccess = (e) => {
      clearTimeout(timeout);
      const db = e.target.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) return resolve(null);
      const tx = db.transaction(IDB_STORE, 'readonly');
      const getReq = tx.objectStore(IDB_STORE).get(key);
      getReq.onsuccess = () => resolve(getReq.result ?? null);
      getReq.onerror = () => resolve(null);
    };
    req.onerror = () => {
      clearTimeout(timeout);
      resolve(null);
    };
  });
}

async function _blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result.split(',')[1]);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

async function _resizeImageIfNeeded(blob, maxKBytes = 500) {
  if (blob.size <= maxKBytes * 1024 && blob.type === 'image/jpeg') return blob;
  const img = await createImageBitmap(blob);
  let {width, height} = img;
  const maxDim = 512;
  if (width > maxDim || height > maxDim) {
    const ratio = Math.min(maxDim / width, maxDim / height);
    width = Math.floor(width * ratio);
    height = Math.floor(height * ratio);
  }
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, width, height);
  let quality = 0.9;
  let resizedBlob = await canvas.convertToBlob({type: 'image/jpeg', quality});
  while (resizedBlob.size > maxKBytes * 1024 && quality > 0.1) {
    quality -= 0.15;
    resizedBlob = await canvas.convertToBlob({type: 'image/jpeg', quality});
  }
  return resizedBlob;
}
