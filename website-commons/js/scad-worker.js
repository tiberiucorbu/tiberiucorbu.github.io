import { initWasm } from "/openscad-wasm/openscad.js";
import { unzipSync } from "/node_modules/fflate/esm/browser.js";

let renderingQueue = Promise.resolve();

async function loadLibraries(instance) {
    try {
        console.log("[Worker] Loading libraries to instance...");
        const response = await fetch('/openscad-wasm/scad-libraries.zip');
        const buffer = await response.arrayBuffer();
        const unzipped = unzipSync(new Uint8Array(buffer));
        
        try { instance.FS.mkdir('/libraries'); } catch(e) {}
        
        for (const [path, data] of Object.entries(unzipped)) {
            if (data.length === 0) { // Directory
                const parts = path.split('/');
                let current = '/libraries';
                for (const part of parts) {
                    if (!part) continue;
                    current += '/' + part;
                    try { instance.FS.mkdir(current); } catch(e) {}
                }
            } else { // File
                const parts = path.split('/');
                const filename = parts.pop();
                let current = '/libraries';
                for (const part of parts) {
                    current += '/' + part;
                    try { instance.FS.mkdir(current); } catch(e) {}
                }
                instance.FS.writeFile(`${current}/${filename}`, data);
            }
        }
        console.log("[Worker] Libraries loaded to instance.");
    } catch (e) {
        console.error("[Worker] Failed to load libraries:", e);
    }
}

self.onmessage = async (e) => {
    const { id, code, src } = e.data;
    
    renderingQueue = renderingQueue.then(async () => {
        let instance = null;
        try {
            console.log(`[Worker ${id}] Initializing fresh OpenSCAD instance...`);
            instance = await initWasm({
                print: (text) => console.log(`[OpenSCAD ${id}]: ${text}`),
                printErr: (text) => {
                    // Filter out localization noise
                    if (text.includes("Could not initialize localization")) return;
                    
                    if (text.toLowerCase().includes("error")) {
                        console.error(`[OpenSCAD ${id} Error]: ${text}`);
                    } else {
                        console.log(`[OpenSCAD ${id}]: ${text}`);
                    }
                }
            });

            // Create dummy localization path to satisfy OpenSCAD
            try {
                instance.FS.mkdirTree('/share/openscad/locale');
            } catch(e) {}

            // We still need to load libraries for each fresh instance
            // (Note: The zip itself will be cached by the browser's fetch)
            await loadLibraries(instance);

            // Rewrite includes
            const processedCode = code.replace(/^(\s*(include|use)\s+<)([^>]+)(>)/gm, (match, prefix, type, path, suffix) => {
                if (path.startsWith('/')) return match;
                return `${prefix}/libraries/${path}${suffix}`;
            });

            const inputPath = `/input_${id}.scad`;
            const outputPath = `/output_${id}.stl`;

            instance.FS.writeFile(inputPath, processedCode);
            
            try {
                instance.callMain([inputPath, "-o", outputPath]);
            } catch (callMainError) {
                if (callMainError === 0 || callMainError?.status === 0) {
                    // Success
                } else {
                    throw callMainError;
                }
            }

            const stlData = instance.FS.readFile(outputPath);
            
            // Transfer the buffer back
            self.postMessage({ id, stlData }, [stlData.buffer]);
        } catch (error) {
            let errorMessage = "Unknown error";
            if (error instanceof Error) {
                errorMessage = error.message + "\n" + error.stack;
            } else if (typeof error === 'number') {
                errorMessage = `WASM Exception/Exit Code: ${error}`;
            } else if (typeof error === 'string') {
                errorMessage = error;
            } else {
                try {
                    errorMessage = JSON.stringify(error);
                } catch(e) {
                    errorMessage = String(error);
                }
            }
            console.error(`[Worker ${id}] Render error:`, error);
            self.postMessage({ id, error: errorMessage });
        } finally {
            // No explicit way to "destroy" an emscripten instance, 
            // but letting it go out of scope helps GC.
            instance = null;
        }
    });
};
