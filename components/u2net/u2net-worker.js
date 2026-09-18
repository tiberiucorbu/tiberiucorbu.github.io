
import { InferenceSession, env, Tensor } from '/node_modules/onnxruntime-web/dist/ort.all.min.mjs';

// Set wasm paths
env.wasm.wasmPaths = '/node_modules/onnxruntime-web/dist/';

let session = null;

async function loadModel(modelPath = '/components/u2net/model/u2netp.onnx') {
    if (session) return session;
    session = await InferenceSession.create(modelPath);
    return session;
}

self.onmessage = async (e) => {
    const { imgData, width, height } = e.data;
    
    try {
        const sess = await loadModel();
        
        // input is expected to be 320x320 for this model
        // We assume the main thread already resized it or we handle it here if it's different
        // In the current u2net.js, it was resized to 320x320 before passing to getMask
        
        const input = new Float32Array(3 * width * height);
        const mean = [0.485, 0.456, 0.406];
        const std = [0.229, 0.224, 0.225];
        
        for (let i = 0; i < width * height; i++) {
            input[i] = (imgData[i * 4] / 255.0 - mean[0]) / std[0]; // R
            input[i + width * height] = (imgData[i * 4 + 1] / 255.0 - mean[1]) / std[1]; // G
            input[i + 2 * width * height] = (imgData[i * 4 + 2] / 255.0 - mean[2]) / std[2]; // B
        }
        
        const tensor = new Tensor('float32', input, [1, 3, width, height]);
        const feeds = { [sess.inputNames[0]]: tensor };
        const results = await sess.run(feeds);
        
        const output = results[sess.outputNames[0]].data;
        
        let min = Infinity, max = -Infinity;
        for (let i = 0; i < output.length; i++) {
            if (output[i] < min) min = output[i];
            if (output[i] > max) max = output[i];
        }
        
        const maskData = new Uint8ClampedArray(width * height * 4);
        for (let i = 0; i < output.length; i++) {
            const val = Math.round(((output[i] - min) / (max - min + 1e-8)) * 255);
            maskData[i * 4] = val;
            maskData[i * 4 + 1] = val;
            maskData[i * 4 + 2] = val;
            maskData[i * 4 + 3] = 255;
        }
        
        self.postMessage({ maskData, width, height }, [maskData.buffer]);
    } catch (err) {
        self.postMessage({ error: err.message });
    }
};
