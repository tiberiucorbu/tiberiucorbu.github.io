/**
 * Brain module — consolidated offline-first model management.
 */

export const MODEL_PRESETS = {
  'chrome-ai':     {id: 'chrome-ai', label: 'Chrome Built-in AI (Gemini Nano)', builtin: true},
  'gemma-4':       {id: 'onnx-community/gemma-4-e2b-it-ONNX', label: 'Gemma 4 (WebGPU)'},
  'qwen-0.5b':     {id: 'onnx-community/Qwen2.5-0.5B-Instruct-ONNX', label: 'Qwen 2.5 0.5B (Fastest)'},
  'deepseek-r1':   {id: 'onnx-community/DeepSeek-R1-Distill-Qwen-1.5B-ONNX', label: 'DeepSeek R1 1.5B'},
  'phi-3.5-mini':  {id: 'onnx-community/Phi-3.5-mini-instruct-onnx-web', label: 'Phi 3.5 Mini (WebGPU Required)'},
  'bert-base':    {id: 'Xenova/bert-base-uncased', label: 'BERT Base (Embeddings)'},
  'nougat-small':  {id: 'Xenova/nougat-small', label: 'Nougat Small (OCR/Visual)', visual: true},
  'donut-base':    {id: 'Xenova/donut-base', label: 'Donut Base (OCR/Visual)', visual: true},
  'vit-gpt2':      {id: 'Xenova/vit-gpt2-image-captioning', label: 'ViT-GPT2 (Captioning)', visual: true},
  'paddle-ocr-vl': {id: 'lbm364dl/PaddleOCR-VL-1.5-ONNX', label: 'PaddleOCR-VL 1.5 (Experimental)', visual: true},
  'florence-2':    {id: 'onnx-community/Florence-2-base-ft', label: 'Florence-2 (Experimental)', visual: true},
  // Remote Providers
  'ramalama':      {id: 'remote-ramalama', label: 'Remote: RamaLama (Local)', remote: true},
  'ollama':        {id: 'remote-ollama', label: 'Remote: Ollama', remote: true},
  'claude':        {id: 'remote-claude', label: 'Remote: Claude (Anthropic)', remote: true},
  'gemini':        {id: 'remote-gemini', label: 'Remote: Gemini (Google)', remote: true},
};

const GEN_FILES = ['config.json', 'generation_config.json', 'tokenizer.json', 'tokenizer_config.json', 'onnx/model_q4.onnx'];
const QWEN_FILES = ['config.json', 'generation_config.json', 'tokenizer.json', 'tokenizer_config.json', 'vocab.json', 'merges.txt', 'special_tokens_map.json', 'added_tokens.json', 'onnx/model_q4.onnx'];
const PHI_FILES = ['config.json', 'generation_config.json', 'tokenizer.json', 'tokenizer_config.json', 'tokenizer.model', 'onnx/model_q4f16.onnx', 'onnx/model_q4f16.onnx_data'];
const GEMMA_FILES = ['config.json', 'generation_config.json', 'tokenizer.json', 'tokenizer_config.json', 'preprocessor_config.json', 'processor_config.json', 'onnx/embed_tokens_q4.onnx', 'onnx/embed_tokens_q4.onnx_data', 'onnx/vision_encoder_q4.onnx', 'onnx/vision_encoder_q4.onnx_data', 'onnx/decoder_model_merged_q4.onnx', 'onnx/decoder_model_merged_q4.onnx_data'];
const BERT_FILES = ['config.json', 'tokenizer.json', 'tokenizer_config.json', 'onnx/model.onnx'];
const VISUAL_FILES = ['config.json', 'generation_config.json', 'tokenizer.json', 'tokenizer_config.json', 'preprocessor_config.json', 'special_tokens_map.json', 'quantize_config.json', 'onnx/encoder_model_quantized.onnx', 'onnx/decoder_model_quantized.onnx', 'onnx/decoder_with_past_model_quantized.onnx'];
function _getModelFiles(modelId) {
  const preset = Object.values(MODEL_PRESETS).find(p => p.id === modelId);
  if (modelId.includes('Florence')) return ['config.json', 'tokenizer.json', 'tokenizer_config.json', 'preprocessor_config.json', 'onnx/decoder_model_merged_quantized.onnx', 'onnx/encoder_model_quantized.onnx', 'onnx/embed_tokens.onnx', 'onnx/vision_encoder_quantized.onnx'];
  if (preset?.visual) return VISUAL_FILES;
  if (modelId.includes('Phi-3.5')) return PHI_FILES;
  if (modelId.includes('gemma-4')) return GEMMA_FILES;
  if (modelId.includes('Qwen') || modelId.includes('qwen')) return QWEN_FILES;
  if (modelId.includes('DeepSeek') || modelId.includes('Phi-3')) return GEN_FILES;
  return GEN_FILES; // Default to gen files if unknown
}

const TJS_CACHE_NAME = 'transformers-cache';
const IDB_NAME = 'brain';
const IDB_STORE = 'config';

let _activeModelId = null;
let _loading = false;
let _statusFns = new Set();
let _pendingResolves = [];

export function onBrainStatus(fn) { _statusFns.add(fn); return () => _statusFns.delete(fn); }
export function isBrainReady() { return _activeModelId !== null; }
export function getActiveModelId() { return _activeModelId; }

let _worker = null;
let _workerCallbacks = new Map();
let _workerId = 0;

function _getWorker() {
  if (!_worker) {
    _worker = new Worker(new URL('./brain-worker.js?v=' + Date.now(), import.meta.url), {type: 'module'});
    _worker.onerror = (err) => console.error('Worker spawn error:', err.message);
    _worker.onmessage = (e) => {
      if (e.data.type === 'status') {
        _status(e.data.msg, e.data.progress);
      } else {
        const cb = _workerCallbacks.get(e.data.id);
        if (cb) {
          _workerCallbacks.delete(e.data.id);
          if (e.data.type === 'error') cb.reject(new Error(e.data.error));
          else cb.resolve(e.data.result);
        }
      }
    };
  }
  return _worker;
}

function _callWorker(type, payload) {
  return new Promise((resolve, reject) => {
    const id = _workerId++;
    _workerCallbacks.set(id, {resolve, reject});
    console.log('Sending message to worker:', type, id);
    _getWorker().postMessage({type, id, payload});
  });
}

export async function loadModel(modelId, options = {}) {
  const preset = Object.values(MODEL_PRESETS).find(p => p.id === modelId);
  if (modelId === 'chrome-ai' || preset?.builtin) {
    _activeModelId = modelId;
    const avail = await checkChromeAIAvailability();
    if (avail === 'unavailable') {
      throw new Error('Chrome Built-in AI (Gemini Nano) is unavailable on this device. ' + _CHROME_AI_HELP);
    }
    if (avail === 'downloadable' || avail === 'downloading') {
      _status('Downloading / initializing Gemini Nano in Chrome...');
      await downloadModel('chrome-ai');
      return;
    }
    _status('Gemini Nano ready');
    return;
  }
  if (preset?.remote) {
    _activeModelId = modelId;
    _status('Remote model ready');
    return;
  }
  const rootHandle = options.rootHandle || await _acquireRootHandle();
  await _callWorker('load', {
    modelId,
    rootHandle,
    options: {
      useGpu: localStorage.getItem('brain-use-gpu') === 'true',
      ...options
    }
  });
  _activeModelId = modelId;
}

export async function brain(textOrImage, modelId, options = {}) {
  const preset = Object.values(MODEL_PRESETS).find(p => p.id === modelId);
  
  if (modelId === 'chrome-ai' || preset?.builtin) {
    _activeModelId = modelId;
    return _brainChromeAI(textOrImage, options);
  }

  if (preset?.remote) {
    return _brainRemote(textOrImage, modelId, options);
  }

  // Ensure pipeline is loaded
  if (_activeModelId !== modelId) {
    await loadModel(modelId, options);
  }

  const rootHandle = options.rootHandle || await _acquireRootHandle();
  return await _callWorker('brain', {
    textOrImage,
    modelId,
    rootHandle,
    options: {
      useGpu: localStorage.getItem('brain-use-gpu') === 'true',
      ...options
    }
  });
}

export async function embed(textOrTexts, modelId, options = {}) {
  let embedModelId = modelId;
  const preset = Object.values(MODEL_PRESETS).find(p => p.id === modelId);
  if (modelId === 'chrome-ai' || preset?.remote || preset?.builtin || !modelId?.includes('bert')) {
    embedModelId = MODEL_PRESETS['bert-base'].id;
  }
  const rootHandle = options.rootHandle || await _getRootHandle();
  return await _callWorker('embed', { textOrTexts, modelId: embedModelId, rootHandle });
}

async function _brainRemote(textOrImage, modelId, options) {
  _status('Calling remote API...');
  
  try {
    if (modelId === 'remote-ramalama') {
      const endpoint = localStorage.getItem('brain-ramalama-endpoint') || 'http://localhost:8080/v1/chat/completions';
      const modelName = localStorage.getItem('brain-ramalama-model') || 'qwen2.5vl:3b';
      
      let content = typeof textOrImage === 'string' ? textOrImage : '';
      if (textOrImage && typeof textOrImage === 'object' && textOrImage.type !== undefined) {
        const resizedBlob = await _resizeImageIfNeeded(textOrImage);
        const base64 = await _blobToBase64(resizedBlob);
        content = [
          { type: 'text', text: options.prompt || 'Analyze this document and extract parameters as JSON.' },
          { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${base64}` } }
        ];
      }

      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: modelName,
          messages: [{ role: 'user', content }],
          stream: false,
          temperature: options.temperature ?? 0.0,
          top_p: options.top_p ?? 1.0,
          max_tokens: options.max_new_tokens ?? 512,
        }),
      });
      
      if (!resp.ok) throw new Error(`RamaLama error: ${resp.status}`);
      const data = await resp.json();
      _status('Ready');
      return data.choices[0].message.content;
    }

    const prompt = textOrImage instanceof Blob ? 'Image provided but not yet supported via remote bridge' : textOrImage;

    if (modelId === 'remote-ollama') {
      const endpoint = localStorage.getItem('brain-ollama-endpoint') || 'http://localhost:11434/api/generate';
      const modelName = localStorage.getItem('brain-ollama-model') || 'deepseek-r1:1.5b';
      try {
        const resp = await fetch(endpoint, {
          method: 'POST',
          body: JSON.stringify({ model: modelName, prompt, stream: false }),
        });
        if (!resp.ok) throw new Error(`Ollama error: ${resp.status}`);
        const data = await resp.json();
        _status('Ready');
        return data.response;
      } catch (err) {
        if (err.message.includes('Failed to fetch')) throw new Error('Ollama not running or CORS issue. Ensure Ollama is running and OLLAMA_ORIGINS="*" is set.');
        throw err;
      }
    }

    if (modelId === 'remote-claude') {
      const key = localStorage.getItem('brain-claude-key');
      if (!key) throw new Error('Claude API Key missing');
      const resp = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'x-api-key': key,
          'anthropic-version': '2023-06-01',
          'content-type': 'application/json',
          'anthropic-dangerous-direct-browser-access': 'true'
        },
        body: JSON.stringify({ model: 'claude-3-haiku-20240307', max_tokens: 1024, messages: [{ role: 'user', content: prompt }] }),
      });
      if (!resp.ok) throw new Error(`Claude API error: ${resp.status}`);
      const data = await resp.json();
      _status('Ready');
      return data.content[0].text;
    }

    if (modelId === 'remote-gemini') {
      const key = localStorage.getItem('brain-gemini-key');
      const model = localStorage.getItem('brain-gemini-model') || 'gemini-1.5-pro';
      if (!key) throw new Error('Gemini API Key missing');
      const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
      });
      if (!resp.ok) throw new Error(`Gemini API error: ${resp.status}`);
      const data = await resp.json();
      _status('Ready');
      return data.candidates[0].content.parts[0].text;
    }
    
    throw new Error('Unknown remote model');
  } catch (err) {
    _status(`Error: ${err.message}`);
    throw err;
  }
}

// Chrome's Prompt API: the global `LanguageModel` (Chrome 148+ on the web, 138+ in extensions).
// The old `window.ai.languageModel` surface is kept only as a fallback for very old builds.
// Docs: https://developer.chrome.com/docs/ai/prompt-api
function _getChromeLanguageModel() {
  if (typeof LanguageModel !== 'undefined') return LanguageModel;
  if (typeof window !== 'undefined' && window.ai?.languageModel) return window.ai.languageModel;
  return null;
}

const _IN_EXTENSION = typeof chrome !== 'undefined' && !!chrome.runtime?.id;

/**
 * Options for availability()/create()/prompt(). The docs insist availability() gets the same
 * expected input/output as the session you will create, so build them in one place.
 * Languages the API accepts: en, ja, es, de, fr.
 */
function _chromeModelOptions(options = {}, {image = false} = {}) {
  const languages = options.languages || ['en'];
  const o = {
    expectedInputs: [{type: 'text', languages}, ...(image ? [{type: 'image'}] : [])],
    expectedOutputs: [{type: 'text', languages}],
  };
  return o;
}

function _chromeSessionOptions(options = {}, flags = {}) {
  const o = _chromeModelOptions(options, flags);
  if (options.systemPrompt) o.initialPrompts = [{role: 'system', content: options.systemPrompt}];
  // temperature/topK are extension-only (and must come as a pair); web pages use samplingMode.
  if (_IN_EXTENSION && options.temperature !== undefined && options.topK !== undefined) {
    o.temperature = options.temperature;
    o.topK = options.topK;
  }
  if (options.samplingMode) o.samplingMode = options.samplingMode;
  return o;
}

const _AVAILABILITY = {readily: 'available', 'after-download': 'downloadable', no: 'unavailable'};

/** -> 'available' | 'downloadable' | 'downloading' | 'unavailable' (old values are mapped). */
export async function checkChromeAIAvailability(options = {}) {
  const lm = _getChromeLanguageModel();
  if (!lm) return 'unavailable';
  try {
    if (typeof lm.availability === 'function') {
      const r = await lm.availability(_chromeModelOptions(options, {image: !!options.image}));
      return _AVAILABILITY[r] ?? r;
    }
    if (typeof lm.capabilities === 'function') {       // pre-2025 builds
      const caps = await lm.capabilities();
      return _AVAILABILITY[caps.available] ?? caps.available;
    }
  } catch (e) {
    console.warn('[Brain] Failed to check Chrome AI availability:', e);
  }
  return 'unavailable';
}

/**
 * Explains an 'unavailable' status. "No API at all" and "the API says this device can't run it"
 * have different fixes, so tell them apart and report what each availability() call returned.
 */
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
  else if (!d.hasApi) d.hint = `LanguageModel is not defined in this ${d.vendor}${d.chrome ? ' ' + d.chrome : ''}. Use desktop Google Chrome 148+ (other Chromium browsers and managed/policy-restricted Chrome often lack it), and open it in a top-level tab, not an iframe or worker.`;
  else if (vals.some(v => v === 'available' || v === 'downloadable' || v === 'downloading') && vals.includes('unavailable'))
    d.hint = 'Chrome supports the model, but not with these input/output options. Details in the console (diagnoseChromeAI).';
  else if (vals.every(v => v === 'unavailable'))
    d.hint = 'Chrome itself reports this device cannot run the model. Usual causes: GPU with 4 GB VRAM or less (and under 16 GB RAM / 4 cores), under 22 GB free on the Chrome profile drive, a metered connection, or a policy disabling it. See chrome://on-device-internals.';
  else if (vals.every(v => v === 'available' || v === 'downloadable' || v === 'downloading'))
    d.hint = 'Chrome reports the model is usable here (status: ' + vals[0] + ').';
  else d.hint = 'Unexpected availability result; see the console.';
  return d;
}

const _CHROME_AI_HELP = 'Needs desktop Chrome 148+ (no flags on current builds), an Unmetered connection for the first download, ~22 GB free disk and a GPU with >4 GB VRAM. Check chrome://version and chrome://on-device-internals.';

async function _brainChromeAI(textOrImage, options = {}) {
  _status('Checking Chrome Built-in AI...');
  const lm = _getChromeLanguageModel();
  if (!lm) {
    throw new Error('Chrome Built-in AI (Gemini Nano) is not available in this browser. ' + _CHROME_AI_HELP);
  }

  const isImage = textOrImage instanceof Blob;
  const availability = await checkChromeAIAvailability({...options, image: isImage});
  if (availability === 'unavailable') {
    throw new Error('Chrome Built-in AI is unavailable on this device. ' + _CHROME_AI_HELP);
  }

  _status('Thinking with Gemini Nano...');
  const sessionOptions = _chromeSessionOptions(options, {image: isImage});
  sessionOptions.monitor = (m) => {
    m.addEventListener('downloadprogress', (e) => {
      // e.loaded is a 0..1 fraction in the current API (older builds sent bytes + total)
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
            {type: 'image', value: textOrImage}
          ]
        }]);
        _status('Ready');
        return result;
      } catch (imgErr) {
        throw new Error('Image input failed in this Chrome version: ' + imgErr.message);
      }
    }
    let promptText = typeof textOrImage === 'string' ? textOrImage : '';
    if (Array.isArray(textOrImage)) {
      promptText = textOrImage.map(m => `${m.role === 'user' ? 'User' : m.role === 'assistant' ? 'Assistant' : 'System'}: ${m.content}`).join('\n');
    }
    const result = await session.prompt(promptText);
    _status('Ready');
    return result;
  } finally {
    session.destroy?.();
  }
}

export async function downloadModel(modelId, options = {}) {
  if (modelId === 'chrome-ai') {
    const lm = _getChromeLanguageModel();
    if (!lm) {
      throw new Error('Chrome Built-in AI is not available in this browser. ' + _CHROME_AI_HELP);
    }
    _status('Preparing Gemini Nano...', 0);
    // create() must run from a user gesture to start the download (the callers are button clicks)
    const session = await lm.create({
      ..._chromeModelOptions(options),
      monitor(m) {
        m.addEventListener('downloadprogress', (e) => {
          const pct = e.total ? Math.round((e.loaded / e.total) * 100) : Math.round(e.loaded * 100);
          _status(`Downloading Gemini Nano: ${pct}%`, pct);
        });
      }
    });
    await session.prompt('Warm up');
    session.destroy?.();
    _status('Gemini Nano is ready!');
    return;
  }

  const rootHandle = await _acquireRootHandle();
  if (!rootHandle) throw new Error('No folder selected');
  console.log('Calling worker download...');
  await _callWorker('download', { modelId, rootHandle, options });
  console.log('Worker download done');
}

export async function hasLocalModel(modelId) {
  if (!modelId) return false;
  const preset = Object.values(MODEL_PRESETS).find(p => p.id === modelId);
  if (preset?.remote) return true;
  if (modelId === 'chrome-ai' || preset?.builtin) {
    const avail = await checkChromeAIAvailability();
    return avail === 'available';
  }

  // 1. Check if model is served via local HTTP server (/models/...)
  try {
    const resp = await fetch(`/models/${modelId}/config.json`, { method: 'HEAD' });
    if (resp.ok) return true;
  } catch (e) {}

  // 2. Check local directory handle or OPFS (non-interactive on restore)
  try {
    const rootHandle = await _acquireRootHandle({interactive: false});
    if (!rootHandle) return false;
    const dir = await _navigateSubdir(rootHandle, modelId);
    const files = _getModelFiles(modelId);
    for (const file of files) {
      await _readFile(dir, file);
    }
    return true;
  } catch { return false; }
}

export async function pickRootDirectory() {
  if (!window.showDirectoryPicker) {
    throw new Error('Folder picker not supported in this browser. Local models can still be served via the /models folder or downloaded to browser storage (OPFS).');
  }
  const handle = await window.showDirectoryPicker({mode: 'readwrite'});
  await _idbPut('root-dir', handle);
  return handle;
}

async function _acquireRootHandle({interactive = true} = {}) {
  try {
    let h = await _getRootHandle();
    if (h && typeof h.queryPermission === 'function') {
      let perm = await h.queryPermission({mode: 'readwrite'});
      if (perm === 'prompt' && interactive) {
        try { perm = await h.requestPermission({mode: 'readwrite'}); } catch(e) { console.error(e); }
      }
      if (perm === 'granted') return h;
    }
  } catch (err) {
    console.warn('Could not query root handle permission:', err);
  }

  if (typeof navigator !== 'undefined' && navigator.storage?.getDirectory) {
    try {
      const h = await navigator.storage.getDirectory();
      if (interactive) await _idbPut('root-dir', h);
      return h;
    } catch (e) {
      console.warn('OPFS not accessible:', e);
    }
  }
  return null;
}

export function getGpuPreference() { return localStorage.getItem('brain-use-gpu') === 'true'; }
export function saveGpuPreference(useGpu) { localStorage.setItem('brain-use-gpu', useGpu ? 'true' : 'false'); }

export function resetBrain() { 
  if (_worker) { _worker.terminate(); _worker = null; }
  _workerCallbacks.clear();
  _activeModelId = null; 
  _loading = false; 
}
export async function clearBrainCache() { resetBrain(); await Promise.all([caches.delete(TJS_CACHE_NAME), caches.delete('tjs-models')]); _status('Cache cleared'); }
export async function getSavedModelId() { return (await _idbGet('selected-model')) || MODEL_PRESETS['deepseek-r1'].id; }
export async function saveSelectedModelId(id) { await _idbPut('selected-model', id); }

function _status(msg, progress) { for (const fn of _statusFns) fn(msg, progress); }
async function _getRootHandle() { return _idbGet('root-dir'); }
async function _navigateSubdir(h, path) { let d = h; for (const p of path.split('/')) d = await d.getDirectoryHandle(p); return d; }
async function _getOrCreateSubdir(h, path) { let d = h; for (const p of path.split('/')) d = await d.getDirectoryHandle(p, {create:true}); return d; }
async function _writeFile(h, path, data) {
  const parts = path.split('/'); let d = h;
  for (let i=0; i<parts.length-1; i++) d = await d.getDirectoryHandle(parts[i], {create:true});
  const fh = await d.getFileHandle(parts.at(-1), {create:true});
  const w = await fh.createWritable(); await w.write(data); await w.close();
}
async function _readFile(h, path) {
  const parts = path.split('/'); let d = h;
  for (let i=0; i<parts.length-1; i++) d = await d.getDirectoryHandle(parts[i]);
  const fh = await d.getFileHandle(parts.at(-1)); return fh.getFile();
}

const _db = () => new Promise((res, rej) => {
  const r = indexedDB.open(IDB_NAME, 2);
  r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(IDB_STORE)) r.result.createObjectStore(IDB_STORE); };
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
});
async function _idbPut(k, v) { const db = await _db(); const tx = db.transaction(IDB_STORE, 'readwrite'); tx.objectStore(IDB_STORE).put(v, k); }
async function _idbGet(key) {
  return new Promise((resolve, reject) => {
    let timeout = setTimeout(() => reject(new Error('IndexedDB open timeout (browser restart may be required)')), 2000);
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
  let width = img.width;
  let height = img.height;
  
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
  let resizedBlob = await canvas.convertToBlob({ type: 'image/jpeg', quality });
  
  while (resizedBlob.size > maxKBytes * 1024 && quality > 0.1) {
    quality -= 0.15;
    resizedBlob = await canvas.convertToBlob({ type: 'image/jpeg', quality });
  }
  
  return resizedBlob;
}
