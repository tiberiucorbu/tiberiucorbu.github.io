/**
 * Marker Embedding Engine for VibeCheck (TypeScript Definition & Reference)
 */

import type * as ort from 'onnxruntime-web';

export interface MarkerEmbeddingConfig {
    modelPath: string;
    wasmPath: string;
    targetWidth: number;
    targetHeight: number;
    channels: 1 | 3;
    embeddingDim: number;
    normalizeRange: '[-1, 1]' | '[0, 1]';
    numThreads: number;
    executionProviders: ('webgpu' | 'wasm')[];
}

export interface RegionOfInterest {
    x: number;
    y: number;
    width: number;
    height: number;
}

export interface PreprocessingOptions {
    targetWidth?: number;
    targetHeight?: number;
    channels?: 1 | 3;
    normalizeRange?: '[-1, 1]' | '[0, 1]';
}

export interface MarkerMatchCandidate {
    itemId: string;
    code: string;
    similarity: number;
    updatedAt: string;
}

export interface MatchResult {
    liveEmbedding: Float32Array;
    matches: MarkerMatchCandidate[];
    bestMatch: MarkerMatchCandidate | null;
    patchCanvas: HTMLCanvasElement | OffscreenCanvas;
}

// SqlJs Database interface minimal typing
export interface SqlJsDatabase {
    run(sql: string, params?: any[]): void;
    prepare(sql: string): {
        bind(params: any[]): void;
        step(): boolean;
        getAsObject(): Record<string, any>;
        free(): void;
    };
}

export declare function getOrt(): Promise<typeof ort>;
export declare function initMarkerEmbeddingSession(customConfig?: Partial<MarkerEmbeddingConfig>): Promise<ort.InferenceSession>;
export declare function preprocessMarkerPatchToTensor(
    source: HTMLCanvasElement | HTMLVideoElement | HTMLImageElement | ImageBitmap,
    roi: RegionOfInterest,
    options?: PreprocessingOptions
): Promise<{ tensor: ort.Tensor; canvas: HTMLCanvasElement | OffscreenCanvas }>;
export declare function vectorNorm(vec: Float32Array): number;
export declare function l2Normalize(vec: Float32Array): Float32Array;
export declare function extractMarkerEmbedding(inputTensor: ort.Tensor, activeSession?: ort.InferenceSession | null): Promise<Float32Array>;
export declare function cosineSimilarity(vecA: Float32Array, vecB: Float32Array): number;
export declare function embeddingToBlob(embedding: Float32Array): Uint8Array;
export declare function blobToEmbedding(blob: Uint8Array | ArrayBuffer): Float32Array;
export declare function initMarkerEmbeddingSchema(db: SqlJsDatabase): void;
export declare function saveMarkerEmbedding(db: SqlJsDatabase, code: string, itemId: string, embedding: Float32Array): void;
export declare function findMatchingMarkerInstances(
    db: SqlJsDatabase,
    code: string | null | undefined,
    liveEmbedding: Float32Array,
    options?: { similarityThreshold?: number; limit?: number }
): MarkerMatchCandidate[];
export declare function matchLiveMarkerSignature(
    db: SqlJsDatabase,
    source: HTMLCanvasElement | HTMLVideoElement | HTMLImageElement,
    roi: RegionOfInterest,
    semanticCode: string,
    options?: PreprocessingOptions & { similarityThreshold?: number; limit?: number }
): Promise<MatchResult>;
