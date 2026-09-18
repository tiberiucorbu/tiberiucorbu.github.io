/**
 * Platform-agnostic embedding generation for recipe cookbooks.
 * Works both in Node.js (CLI) and in the browser.
 */

const BATCH_SIZE = 64;

/**
 * Parse newline-delimited JSON recipe text into structured arrays.
 * @param {string} text  raw NDJSON content
 * @returns {{searchText: string, label: object, detail: object}[]}
 */
export function parseRecipeNdjson(text) {
    const lines = text.trim().split('\n');
    const recipes = [];
    for (const line of lines) {
        const r = JSON.parse(line);
        if (r.error || !r.title) continue;
        const mainIngredients = (r.instructions_detailed || [])
            .map(d => d.ingredient)
            .filter(Boolean)
            .slice(0, 6)
            .join(', ');
        const searchText = mainIngredients
            ? `${r.title} - ${mainIngredients}`
            : r.title;
        recipes.push({
            searchText,
            label: {
                title: r.title,
                serves: r.serves,
                cooking_time_minutes: r.cooking_time_minutes,
                preparation_time_minutes: r.preparation_time_minutes,
            },
            detail: {
                title: r.title,
                description: r.description || '',
                chef: r.chef || '',
                ingredients: r.ingredients || [],
                instructions: r.instructions || [],
                serves: r.serves,
                cooking_time_minutes: r.cooking_time_minutes,
                preparation_time_minutes: r.preparation_time_minutes,
                url: r.url || null,
            },
        });
    }
    return recipes;
}

/**
 * Generate embeddings for all recipes in batches.
 * @param {{searchText: string}[]} recipes
 * @param {(texts: string[]) => Promise<Float32Array[]>} embedFn  caller-provided embedding function
 * @param {(done: number, total: number) => void} [onProgress]
 * @returns {Promise<Float32Array[]>}
 */
export async function generateEmbeddings(recipes, embedFn, onProgress) {
    const allEmbeddings = [];
    for (let i = 0; i < recipes.length; i += BATCH_SIZE) {
        const batch = recipes.slice(i, i + BATCH_SIZE);
        const texts = batch.map(r => r.searchText);
        const vecs = await embedFn(texts);
        for (const vec of vecs) {
            allEmbeddings.push(vec);
        }
        if (onProgress) onProgress(Math.min(i + BATCH_SIZE, recipes.length), recipes.length);
    }
    return allEmbeddings;
}

/**
 * Quantize float embeddings to Int8 and serialize to binary + JSON.
 * @param {Float32Array[]} allEmbeddings
 * @param {{label: object, detail: object}[]} recipes
 * @returns {{bin: ArrayBuffer, labelsJson: string, detailsJson: string}}
 */
export function quantizeAndSerialize(allEmbeddings, recipes) {
    const n = allEmbeddings.length;
    const dim = allEmbeddings[0].length;

    const scales = new Float32Array(n);
    const quantized = new Int8Array(n * dim);

    for (let i = 0; i < n; i++) {
        const vec = allEmbeddings[i];
        let maxAbs = 0;
        for (let j = 0; j < dim; j++) {
            const a = Math.abs(vec[j]);
            if (a > maxAbs) maxAbs = a;
        }
        scales[i] = maxAbs;
        const offset = i * dim;
        for (let j = 0; j < dim; j++) {
            quantized[offset + j] = Math.round(vec[j] / maxAbs * 127);
        }
    }

    const headerSize = 8;
    const scalesSize = n * 4;
    const vectorsSize = n * dim;
    const buffer = new ArrayBuffer(headerSize + scalesSize + vectorsSize);
    const view = new DataView(buffer);
    view.setUint32(0, n, true);
    view.setUint32(4, dim, true);
    new Float32Array(buffer, 8, n).set(scales);
    new Int8Array(buffer, 8 + scalesSize, n * dim).set(quantized);

    return {
        bin: buffer,
        labelsJson: JSON.stringify(recipes.map(r => r.label)),
        detailsJson: JSON.stringify(recipes.map(r => r.detail)),
    };
}
