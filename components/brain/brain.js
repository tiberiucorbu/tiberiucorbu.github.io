/**
 * Brain module — consolidated offline-first model management.
 */

export const MODEL_PRESETS = {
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
  if (modelId.includes('DeepSeek') || modelId.includes('Phi-3') || modelId.includes('Qwen')) return GEN_FILES;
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

export async function brain(textOrImage, modelId, options = {}) {
  const preset = Object.values(MODEL_PRESETS).find(p => p.id === modelId);
  
  if (preset?.remote) {
    return _brainRemote(textOrImage, modelId, options);
  }

  // Check if we need to load the pipeline (which updates status)
  if (_activeModelId !== modelId) {
    const rootHandle = options.rootHandle || await _getRootHandle();
    await _callWorker('load', { modelId, rootHandle, options: { useGpu: localStorage.getItem('brain-use-gpu') === 'true' } });
    _activeModelId = modelId;
  }

  const rootHandle = options.rootHandle || await _getRootHandle();
  return await _callWorker('brain', { textOrImage, modelId, rootHandle, options });
}

export async function embed(textOrTexts, modelId, options = {}) {
  const rootHandle = options.rootHandle || await _getRootHandle();
  return await _callWorker('embed', { textOrTexts, modelId, rootHandle });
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

export async function downloadModel(modelId, options = {}) {
  const rootHandle = await _acquireRootHandle();
  if (!rootHandle) throw new Error('No folder selected');
  console.log('Calling worker download...');
  await _callWorker('download', { modelId, rootHandle, options });
  console.log('Worker download done');
}

export async function hasLocalModel(modelId) {
  const rootHandle = await _getRootHandle();
  if (!rootHandle) return false;
  try {
    const dir = await _navigateSubdir(rootHandle, modelId);
    const files = _getModelFiles(modelId);
    for (const file of files) {
      await _readFile(dir, file);
    }
    return true;
  } catch { return false; }
}

export async function pickRootDirectory() {
  const handle = await window.showDirectoryPicker({mode: 'readwrite'});
  await _idbPut('root-dir', handle);
  return handle;
}

async function _acquireRootHandle() {
  console.log('Acquiring root handle...');
  let h = await _getRootHandle();
  console.log('Got from IDB:', h);
  if (h) {
    console.log('Querying permission...');
    let perm = await h.queryPermission({mode: 'readwrite'});
    console.log('Permission:', perm);
    if (perm === 'prompt') {
      try { perm = await h.requestPermission({mode: 'readwrite'}); } catch(e) { console.error(e); }
    }
    if (perm === 'granted') return h;
  }
  console.log('Falling back to OPFS...');
  h = await navigator.storage.getDirectory();
  console.log('Got OPFS handle');
  await _idbPut('root-dir', h);
  return h;
}

export function getGpuPreference() { return localStorage.getItem('brain-use-gpu') === 'true'; }
export function saveGpuPreference(useGpu) { localStorage.setItem('brain-use-gpu', useGpu ? 'true' : 'false'); }

export function resetBrain() { 
  if (_worker) { _worker.terminate(); _worker = null; }
  _workerCallbacks.clear();
  _activeModelId = null; 
  _loading = false; 
}
export async function clearBrainCache() { resetBrain(); await caches.delete('tjs-models'); _status('Cache cleared'); }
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
