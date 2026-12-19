
/**
 * Brain Worker — handles heavy model loading and inference.
 */

let transformers, pipeline, env, RawImage;
let _pipeline = null;
let _activeModelId = null;
const TJS_CACHE_NAME = 'transformers-cache';



async function _initTransformers() {
  if (transformers) return;
  _status('Loading AI Engine...', 0);
  try {
    transformers = await import('/node_modules/@huggingface/transformers/dist/transformers.min.js');
    pipeline = transformers.pipeline;
    env = transformers.env;
    RawImage = transformers.RawImage || { read: transformers.load_image };
    
    env.allowLocalModels = true;
    env.localModelPath = '/models/';
    env.allowRemoteModels = false;
    env.useBrowserCache = false;
    env.useCustomCache = false;
    env.useWasmCache = false;
    env.backends.onnx.wasm.wasmPaths = '/node_modules/onnxruntime-web/dist/';
    if (typeof navigator !== 'undefined' && navigator.hardwareConcurrency && env.backends?.onnx?.wasm) {
      env.backends.onnx.wasm.numThreads = Math.min(4, Math.max(1, navigator.hardwareConcurrency));
    }
  } catch (e) {
    console.error('[Worker] Failed to import transformers:', e);
    throw new Error('Transformers.js failed to load in worker: ' + e.message);
  }
}

self.onmessage = async (e) => {
  if (!e.data) return;
  const { type, payload, id } = e.data;
  console.log(`[Worker] Received: ${type}`, id);

  try {
    await _initTransformers();

    switch (type) {
      case 'load':
        await _ensurePipeline(payload.modelId, payload.rootHandle, payload.options);
        self.postMessage({ type: 'done', id, result: true });
        break;
      
      case 'brain':
        const brainResult = await _brain(payload.textOrImage, payload.modelId, payload.rootHandle, payload.options);
        self.postMessage({ type: 'done', id, result: brainResult });
        break;

      case 'embed':
        const embedResult = await _embed(payload.textOrTexts, payload.modelId, payload.rootHandle);
        self.postMessage({ type: 'done', id, result: embedResult });
        break;

      case 'download':
        await _downloadModel(payload.modelId, payload.rootHandle, payload.options);
        self.postMessage({ type: 'done', id, result: true });
        break;

      case 'reset':
        _resetBrain();
        self.postMessage({ type: 'done', id, result: true });
        break;
      
      default:
        self.postMessage({ type: 'error', id, error: `Unknown message type: ${type}` });
    }
  } catch (err) {
    console.error(`[Worker Error] ${type}:`, err);
    self.postMessage({ type: 'error', id, error: err.message });
  }
};

function _status(msg, progress) {
  self.postMessage({ type: 'status', msg, progress });
}

async function _brain(textOrImage, modelId, rootHandle, options = {}) {
  const pipe = await _ensurePipeline(modelId, rootHandle, options);
  _status('Thinking...', 0);
  let input = textOrImage;
  
  if (textOrImage instanceof Blob || (textOrImage && textOrImage.buffer)) {
     input = await RawImage.read(textOrImage);
  } else if (Array.isArray(textOrImage)) {
     input = textOrImage;
  } else if (options.messages && Array.isArray(options.messages)) {
     input = options.messages;
  } else if (typeof textOrImage === 'string') {
     if (options.systemPrompt) {
       input = [
         { role: 'system', content: options.systemPrompt },
         { role: 'user', content: textOrImage }
       ];
     } else {
       // Wrap in chat template format so instruct models know when to stop!
       input = [{ role: 'user', content: textOrImage }];
     }
  }
  
  const max_new_tokens = options.max_new_tokens || 60;
  let tokenCount = 0;
  let streamer;
  if (transformers?.TextStreamer && pipe?.tokenizer) {
    try {
      streamer = new transformers.TextStreamer(pipe.tokenizer, {
        skip_prompt: true,
        skip_special_tokens: true,
        callback_function: (chunk) => {
          tokenCount++;
          const pct = Math.min(99, Math.round((tokenCount / max_new_tokens) * 100));
          _status(`Generating: ${tokenCount} tokens (${pct}%)`, pct);
        }
      });
    } catch (e) {
      console.warn('Could not initialize TextStreamer:', e);
    }
  }

  try {
    const genOptions = {
      max_new_tokens,
      temperature: 0.7,
      top_k: 40,
      do_sample: true,
      return_full_text: false,
      ...options
    };
    if (streamer) genOptions.streamer = streamer;

    const result = await pipe(input, genOptions);
    _status('Ready', 100);
    // If we passed chat messages, the output is generated_text which might be an array of messages or a string.
    let text = result[0]?.generated_text ?? result[0]?.summary_text ?? '';
    if (Array.isArray(text) && text.length > 0) {
      text = text[text.length - 1]?.content || '';
    }
    if (typeof text === 'string') {
      // If prompt tags or history leaked in raw string output, isolate the latest assistant message
      if (text.includes('<|im_start|>assistant')) {
        const parts = text.split('<|im_start|>assistant');
        text = parts[parts.length - 1];
      }
      text = text
        .replace(/<\|im_end\|>/g, '')
        .replace(/<\|endoftext\|>/g, '')
        .replace(/<\|im_start\|>/g, '')
        .replace(/^[\s:]*assistant[\s:\n]*/i, '')
        .trim();
    }
    return text;
  } catch (err) {
    if (err.message && err.message.includes('unmapped before mapping was resolved')) {
       throw new Error("WebGPU crashed during generation (VRAM limit exceeded). Please disable the GPU checkbox to use CPU instead.");
    }
    throw err;
  }
}

async function _embed(textOrTexts, modelId, rootHandle) {
  const pipe = await _ensurePipeline(modelId, rootHandle);
  const texts = Array.isArray(textOrTexts) ? textOrTexts : [textOrTexts];
  _status(`Embedding ${texts.length} texts...`);
  
  const results = await pipe(texts, { pooling: 'mean', normalize: true });
  const vectors = Array.isArray(results) ? results.map(r => Array.from(r.data)) : [Array.from(results.data)];
  
  _status('Ready');
  return vectors;
}

async function _ensurePipeline(modelId, rootHandle, workerOptions = {}) {
  if (_pipeline && _activeModelId !== modelId) _resetBrain();
  if (_pipeline) return _pipeline;

  if (!modelId) throw new Error('No modelId provided');
  _activeModelId = modelId;

  _status('Initializing model...');
  
  // Task detection logic
  const mid = modelId.toLowerCase();
  const isDeepSeek = mid.includes('deepseek');
  const isPhi35 = mid.includes('phi-3.5');
  const isPhi3 = mid.includes('phi-3');
  const isQwen = mid.includes('qwen');
  const isGemma = mid.includes('gemma-4');
  const isGen = isDeepSeek || isPhi3 || isPhi35 || isQwen || isGemma;
  const isVisual = mid.includes('nougat') || mid.includes('donut') || mid.includes('florence') || mid.includes('vit-gpt2') || mid.includes('paddleocr');
  
  const task = isGen ? 'text-generation' : (mid.includes('bert') ? 'feature-extraction' : (isVisual ? 'image-to-text' : 'text2text-generation'));
  
  let dtype = 'q8';
  if (isDeepSeek || isPhi3 || isQwen || isGemma) dtype = 'q4';
  if (isPhi35) dtype = 'q4f16';

  const useGpu = workerOptions.useGpu === true;

  if ((isPhi35 || isGemma) && !useGpu) {
    throw new Error('This model requires WebGPU. Please check the GPU box and ensure your browser supports WebGPU.');
  }

  // Override fetch for direct disk access or HTTP /models/ fallback
  const defaultFetch = env.fetch || fetch;
  env.fetch = async (url, options) => {
    let urlStr = url;
    if (url instanceof URL) urlStr = url.href;
    else if (url instanceof Request) urlStr = url.url;
    
    const isModelPath = typeof urlStr === 'string' && (urlStr.includes('/models/') || urlStr.includes('/models-dummy-path/'));

    if (rootHandle && isModelPath) {
      try {
        const marker = urlStr.includes('/models-dummy-path/') ? '/models-dummy-path/' : '/models/';
        const relativePath = urlStr.split(marker)[1];
        const pathParts = relativePath.split('/').map(decodeURIComponent);
        let dir = rootHandle;
        for (let i = 0; i < pathParts.length - 1; i++) {
          dir = await dir.getDirectoryHandle(pathParts[i]);
        }
        const fh = await dir.getFileHandle(pathParts[pathParts.length - 1]);
        const file = await fh.getFile();
        const headers = { 'Content-Type': file.name.endsWith('.json') ? 'application/json' : 'application/octet-stream', 'Content-Length': file.size.toString() };
        if (options && (options.method === 'HEAD' || options.method === 'head')) {
          return new Response(null, { headers });
        }
        
        _status(`Reading from disk: ${file.name}`, 100);
        return new Response(file, { headers });
      } catch (e) {
        // Fall through to server fetch
      }
    }

    if (isModelPath) {
      try {
        const cleanUrl = urlStr.replace('/models-dummy-path/', '/models/');
        const fileName = cleanUrl.split('/').pop();
        if (fileName) _status(`Reading ${fileName}...`, 100);
        const resp = await defaultFetch(cleanUrl, options);
        if (resp.ok) return resp;
      } catch (err) {
        console.warn('Worker server fetch failed for', urlStr, err);
      }
    }

    return defaultFetch(url, options);
  };

  let lastProgressTime = 0;
  
  const pipelineOptions = {
    dtype,
    device: useGpu ? 'webgpu' : 'wasm',
    progress_callback: (p) => { 
      if (p.status === 'progress') {
        const now = Date.now();
        if (now - lastProgressTime > 100 || p.loaded === p.total) {
          const loadedMB = (p.loaded / 1048576).toFixed(1);
          const totalMB = (p.total / 1048576).toFixed(1);
          _status(`Loading ${p.file} (${loadedMB}MB / ${totalMB}MB)`, Math.round((p.loaded/p.total)*100)); 
          lastProgressTime = now;
        }
      } else if (p.status === 'downloading' || p.status === 'init' || p.status === 'done' || p.status === 'ready' || p.status === 'download') {
          _status(p.status === 'done' || p.status === 'ready' ? `Ready: ${p.file}` : `${p.status}: ${p.file || ''}`);
      }
    }
  };

  try {
    _pipeline = await pipeline(task, modelId, pipelineOptions);
  } catch (err) {
    if (err.message && err.message.includes('bad_alloc')) {
      if (useGpu) {
        console.warn('WebGPU out of memory! Falling back to CPU (WASM)...');
        _status('GPU OOM! Falling back to CPU...', 0);
        pipelineOptions.device = 'wasm';
        try {
          _pipeline = await pipeline(task, modelId, pipelineOptions);
        } catch(cpuErr) {
          throw new Error("Out of Memory on both GPU and CPU! This model is too large for your device's limits. Please try a smaller model like Qwen-0.5B.");
        }
      } else {
         throw new Error("CPU (WASM) Out of Memory! This model is too large for your browser's WebAssembly memory limit. Please try a smaller model like Qwen-0.5B.");
      }
    } else {
      throw err;
    }
  }

  _status('Model ready');
  return _pipeline;
}

function _resetBrain() {
  if (_pipeline?.dispose) _pipeline.dispose();
  _pipeline = null;
  _activeModelId = null;
}

async function _downloadModel(modelId, rootHandle, {hfToken} = {}) {
  console.log('[Worker] Starting download for model:', modelId);
  if (!rootHandle) throw new Error('No root handle provided for download');
  
  const files = _getModelFiles(modelId);
  console.log('[Worker] Files to download:', files);
  const modelDir = await _getOrCreateSubdir(rootHandle, modelId);
  console.log('[Worker] Model directory acquired');
  const headers = {'User-Agent': 'huggingface-web-downloader'};
  if (hfToken) headers['Authorization'] = `Bearer ${hfToken}`;

  _status('Calling Hugging Face...', 0);
  for (let i = 0; i < files.length; i++) {
    const isModel = files[i].includes('onnx') || files[i].includes('model');
    _status(isModel ? `Downloading model files (${files[i]})...` : `Fetching ${files[i]}...`, 0);
    const resp = await fetch(`https://huggingface.co/${modelId}/resolve/main/${files[i]}`, { headers });
    if (!resp.ok) throw new Error(`Failed to download ${files[i]}: ${resp.statusText}`);
    
    const contentLength = +(resp.headers.get('Content-Length') || resp.headers.get('X-Linked-Size')) || 0;
    const parts = files[i].split('/'); 
    let d = modelDir;
    for (let j=0; j<parts.length-1; j++) d = await d.getDirectoryHandle(parts[j], {create:true});
    const fh = await d.getFileHandle(parts.at(-1), {create:true});
    const w = await fh.createWritable();
    
    const reader = resp.body.getReader();
    let loaded = 0;
    let lastReport = 0;
    while(true) {
       const {done, value} = await reader.read();
       if (done) break;
       await w.write(value);
       loaded += value.length;
       const now = Date.now();
       if (now - lastReport > 250) {
          const loadedMB = (loaded / 1048576).toFixed(1);
          if (contentLength > 0) {
             const totalMB = (contentLength / 1048576).toFixed(1);
             const pct = Math.round((loaded/contentLength)*100);
             _status(isModel ? `Downloading model files (${loadedMB}MB / ${totalMB}MB)` : `Downloading ${files[i]} (${loadedMB}MB)`, pct);
          } else {
             _status(isModel ? `Downloading model files (${loadedMB}MB)` : `Downloading ${files[i]} (${loadedMB}MB)`, 0);
          }
          lastReport = now;
       }
    }
    await w.close();
    _status(`Got ${files[i]} -> ok`, 100);
  }
  _status('Loaded, you can play now', 100);
}

// Helpers
const GEN_FILES = ['config.json', 'generation_config.json', 'tokenizer.json', 'tokenizer_config.json', 'onnx/model_q4.onnx'];
const QWEN_FILES = ['config.json', 'generation_config.json', 'tokenizer.json', 'tokenizer_config.json', 'vocab.json', 'merges.txt', 'special_tokens_map.json', 'added_tokens.json', 'onnx/model_q4.onnx'];
const PHI_FILES = ['config.json', 'generation_config.json', 'tokenizer.json', 'tokenizer_config.json', 'tokenizer.model', 'onnx/model_q4f16.onnx', 'onnx/model_q4f16.onnx_data'];
const BERT_FILES = ['config.json', 'tokenizer.json', 'tokenizer_config.json', 'onnx/model.onnx'];
const VISUAL_FILES = ['config.json', 'generation_config.json', 'tokenizer.json', 'tokenizer_config.json', 'preprocessor_config.json', 'special_tokens_map.json', 'quantize_config.json', 'onnx/encoder_model_quantized.onnx', 'onnx/decoder_model_quantized.onnx', 'onnx/decoder_with_past_model_quantized.onnx'];

function _getModelFiles(modelId) {
  const mid = modelId.toLowerCase();
  if (mid.includes('florence')) return ['config.json', 'tokenizer.json', 'tokenizer_config.json', 'preprocessor_config.json', 'onnx/decoder_model_merged_quantized.onnx', 'onnx/encoder_model_quantized.onnx', 'onnx/embed_tokens.onnx', 'onnx/vision_encoder_quantized.onnx'];
  if (mid.includes('nougat') || mid.includes('donut') || mid.includes('vit-gpt2')) return VISUAL_FILES;
  if (mid.includes('phi-3.5')) return PHI_FILES;
  if (mid.includes('qwen')) return QWEN_FILES;
  if (mid.includes('deepseek') || mid.includes('phi-3')) return GEN_FILES;
  if (mid.includes('bert')) return BERT_FILES;
  return GEN_FILES;
}

async function _getOrCreateSubdir(h, path) { 
  let d = h; 
  for (const p of path.split('/')) d = await d.getDirectoryHandle(p, {create:true}); 
  return d; 
}

async function _navigateSubdir(h, path) { 
  let d = h; 
  for (const p of path.split('/')) d = await d.getDirectoryHandle(p); 
  return d; 
}

async function _writeFile(h, path, data) {
  const parts = path.split('/'); let d = h;
  for (let i=0; i<parts.length-1; i++) d = await d.getDirectoryHandle(parts[i], {create:true});
  const fh = await d.getFileHandle(parts.at(-1), {create:true});
  const w = await fh.createWritable(); 
  await w.write(data); 
  await w.close();
}

async function _readFile(h, path) {
  const parts = path.split('/'); let d = h;
  for (let i=0; i<parts.length-1; i++) d = await d.getDirectoryHandle(parts[i]);
  const fh = await d.getFileHandle(parts.at(-1)); 
  return fh.getFile();
}
