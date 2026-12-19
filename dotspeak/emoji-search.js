/**
 * Emoji lookup for the glyph picker.
 *
 *  - keyword search over /website-commons/media/emoji-lib.json (instant, English keywords)
 *  - optional AI search through the site's shared embedding engine (any language, loads a model on first use)
 */

let libPromise = null;

export function loadEmojis() {
    libPromise ??= fetch('/website-commons/media/emoji-lib.json')
        .then((r) => {
            if (!r.ok) throw new Error(`emoji-lib.json: HTTP ${r.status}`);
            return r.json();
        })
        .then((obj) => {
            const entries = Object.values(obj);
            const groups = [...new Set(entries.map((e) => e.group))];
            return {entries, keys: Object.keys(obj), groups};
        });
    return libPromise;
}

const norm = (s) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');

/** Rank emojis whose name/keywords contain the query words. Returns entries, best first. */
export function keywordSearch(lib, query, limit = 60) {
    const words = norm(query).split(/[\s,]+/).filter((w) => w.length > 1);
    if (!words.length) return [];
    const scored = [];
    for (const e of lib.entries) {
        const name = norm(e.name);
        const kws = (e.keywords || []).map((k) => norm(k.replace(/_/g, ' ')));
        let score = 0;
        for (const w of words) {
            if (kws.includes(w) || name === w) score += 5;
            else if (name.split(' ').includes(w)) score += 4;
            else if (kws.some((k) => k.split(' ').includes(w))) score += 3;
            else if (name.includes(w)) score += 2;
            else if (kws.some((k) => k.includes(w))) score += 1;
        }
        if (score > 0) scored.push([score, e]);
    }
    scored.sort((a, b) => b[0] - a[0]);
    return scored.slice(0, limit).map((s) => s[1]);
}

let aiState = null;
let extractor = null;

// The shipped emoji-embeddings.bin holds 384-dim vectors, i.e. multilingual-e5-small. (The shared
// embedding-search module embeds with e5-base, 768-dim, which would not match.) So run the small model here.
const MODEL = 'Xenova/multilingual-e5-small';

async function getExtractor(onStatus) {
    if (extractor) return extractor;
    onStatus('Loading AI model (~130 MB, cached after first use)…');
    const {pipeline, env} = await import('@huggingface/transformers');
    env.allowLocalModels = true;
    env.allowRemoteModels = false; // strictly local self-hosted model (no silent Hugging Face fallback)
    env.localModelPath = '/shared-assets/models/';
    env.backends.onnx.wasm.wasmPaths = '/node_modules/onnxruntime-web/dist/';
    extractor = await pipeline('feature-extraction', MODEL, {dtype: 'q8'});
    onStatus('Model loaded');
    return extractor;
}

/** Multilingual semantic search. onStatus receives model loading messages. */
export async function aiSearch(lib, query, onStatus = () => {}, limit = 36) {
    const es = await import('/components/embedding-search/embedding-search.js');
    if (!aiState) {
        // the embedding file holds one vector per emoji-lib entry, in key order
        const labelsUrl = URL.createObjectURL(new Blob([JSON.stringify(lib.keys)], {type: 'application/json'}));
        try {
            aiState = await es.loadEmbeddingDataset('/shared-assets/models/emoji-embeddings.bin', labelsUrl);
        } finally {
            URL.revokeObjectURL(labelsUrl);
        }
    }
    const ex = await getExtractor(onStatus);
    const out = await ex([`query: ${query}`], {pooling: 'mean', normalize: true});
    const vec = new Float32Array(out[0].data);
    if (vec.length !== aiState.dim) throw new Error(`model gives ${vec.length}-dim vectors, data has ${aiState.dim}`);
    const byChar = new Map(lib.entries.map((e) => [e.char, e]));
    return es.findClosest(vec, aiState, limit).map((r) => byChar.get(r.label)).filter(Boolean);
}
