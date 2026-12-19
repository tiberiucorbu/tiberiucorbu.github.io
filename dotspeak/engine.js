/**
 * Loads the Dotspeak engine: Go compiled to WebAssembly (published here by the sibling `dotspeak`
 * project's deploy-web.sh; do not edit dotspeak.wasm / wasm_exec.js by hand, they are a matched pair).
 * Resolves with the global `dotspeak` API (load, media, zip, assemble, oid, oidSheet, stickers).
 */
let enginePromise = null;

export function loadEngine() {
    enginePromise ??= (async () => {
        if (!window.Go) {
            await new Promise((resolve, reject) => {
                const s = document.createElement('script');
                s.src = '/dotspeak/wasm_exec.js';
                s.onload = resolve;
                s.onerror = () => reject(new Error('wasm_exec.js could not be loaded'));
                document.head.append(s);
            });
        }
        const go = new window.Go();
        let result;
        try {
            result = await WebAssembly.instantiateStreaming(fetch('/dotspeak/dotspeak.wasm'), go.importObject);
        } catch {
            const buf = await (await fetch('/dotspeak/dotspeak.wasm')).arrayBuffer();
            result = await WebAssembly.instantiate(buf, go.importObject);
        }
        go.run(result.instance); // never resolves: the Go side keeps serving calls
        return window.dotspeak;
    })();
    return enginePromise;
}

export function download(bytes, name, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([bytes], {type}));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
