/**
 * CLI wrapper: generate recipe embeddings using the shared module.
 *
 * Usage:  node meal-planner/generate-recipe-embeddings.mjs [input.json]
 * Default input: meal-planner/bbccouk-recipes.json
 */

import {pipeline, env} from '@huggingface/transformers';
import {readFileSync, writeFileSync} from 'fs';
import {resolve, dirname} from 'path';
import {fileURLToPath} from 'url';
import {parseRecipeNdjson, generateEmbeddings, quantizeAndSerialize} from './embedding-generator.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(__dirname, '..');
const inputFile = process.argv[2] || resolve(__dirname, 'bbccouk-recipes.json');

env.allowLocalModels = true;
env.allowRemoteModels = false;
env.localModelPath = resolve(projectRoot, 'components/embedding-search/model') + '/';

console.log('Loading model...');
const extractor = await pipeline('feature-extraction', 'Xenova/multilingual-e5-small', {
    dtype: 'q8',
    local_files_only: true,
});

const text = readFileSync(inputFile, 'utf8');
const recipes = parseRecipeNdjson(text);
console.log(`Processing ${recipes.length} valid recipes...`);

const embedFn = async (texts) => {
    const passages = texts.map(t => `passage: ${t}`);
    const output = await extractor(passages, {pooling: 'mean', normalize: true});
    return texts.map((_, i) => new Float32Array(output[i].data));
};

const allEmbeddings = await generateEmbeddings(recipes, embedFn, (done, total) => {
    if (done % (64 * 10) === 0 || done === total) console.log(`  ${done} / ${total}`);
});

console.log('Quantizing...');
const {bin, labelsJson, detailsJson} = quantizeAndSerialize(allEmbeddings, recipes);

const outDir = dirname(inputFile);
writeFileSync(resolve(outDir, 'recipe-embeddings.bin'), Buffer.from(bin));
writeFileSync(resolve(outDir, 'recipe-labels.json'), labelsJson);
writeFileSync(resolve(outDir, 'recipe-details.json'), detailsJson);

const sizeMB = (bin.byteLength / 1024 / 1024).toFixed(1);
console.log(`Done! ${recipes.length} recipes, ${sizeMB} MB embeddings`);
