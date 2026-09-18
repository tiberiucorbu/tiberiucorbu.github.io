// SHA-256 implementation for Mining (Double SHA-256)
// Optimized for TypedArrays

function sha256(data) {
    function rightRotate(value, amount) {
        return (value >>> amount) | (value << (32 - amount));
    }

    const lengthProperty = 'length';
    let i; 

    // Initial hash values
    let hash = [
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
    ];

    const k = [
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
        0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
        0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
        0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
        0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
        0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
        0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
        0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
    ];

    const message = new Uint8Array(data);
    const asciiBitLength = message.length * 8;
    const padded = new Uint8Array(((message.length + 8) >> 6) + 1 << 6);
    padded.set(message);
    padded[message.length] = 0x80;
    
    const view = new DataView(padded.buffer);
    view.setUint32(padded.length - 4, asciiBitLength, false);

    for (let chunkOffset = 0; chunkOffset < padded.length; chunkOffset += 64) {
        const w = new Uint32Array(64);
        for (i = 0; i < 16; i++) {
            w[i] = view.getUint32(chunkOffset + i * 4, false);
        }
        for (i = 16; i < 64; i++) {
            const s0 = rightRotate(w[i - 15], 7) ^ rightRotate(w[i - 15], 18) ^ (w[i - 15] >>> 3);
            const s1 = rightRotate(w[i - 2], 17) ^ rightRotate(w[i - 2], 19) ^ (w[i - 2] >>> 10);
            w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
        }

        let [a, b, c, d, e, f, g, h] = hash;

        for (i = 0; i < 64; i++) {
            const S1 = rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25);
            const ch = (e & f) ^ ((~e) & g);
            const temp1 = (h + S1 + ch + k[i] + w[i]) | 0;
            const S0 = rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22);
            const maj = (a & b) ^ (a & c) ^ (b & c);
            const temp2 = (S0 + maj) | 0;

            h = g; g = f; f = e;
            e = (d + temp1) | 0;
            d = c; c = b; b = a;
            a = (temp1 + temp2) | 0;
        }

        hash[0] = (hash[0] + a) | 0;
        hash[1] = (hash[1] + b) | 0;
        hash[2] = (hash[2] + c) | 0;
        hash[3] = (hash[3] + d) | 0;
        hash[4] = (hash[4] + e) | 0;
        hash[5] = (hash[5] + f) | 0;
        hash[6] = (hash[6] + g) | 0;
        hash[7] = (hash[7] + h) | 0;
    }

    const resultBuffer = new Uint8Array(32);
    const resultView = new DataView(resultBuffer.buffer);
    for (i = 0; i < 8; i++) {
        resultView.setUint32(i * 4, hash[i], false);
    }
    return resultBuffer;
}

function sha256d(data) {
    return sha256(sha256(data));
}

// Stratum Logic
let socket = null;
let currentJob = null;
let mining = false;
let config = {};
let hashesCount = 0;
let lastTime = Date.now();

self.onmessage = (e) => {
    const { type, config: cfg } = e.data;
    if (type === 'start') {
        config = cfg;
        connect();
    } else if (type === 'stop') {
        mining = false;
        if (socket) socket.close();
    }
};

function connect() {
    socket = new WebSocket(config.proxy);
    
    socket.onopen = () => {
        self.postMessage({ type: 'status', data: 'Connected. Subscribing...' });
        socket.send(JSON.stringify({ id: 1, method: "mining.subscribe", params: [] }));
    };

    socket.onmessage = (msg) => {
        const res = JSON.parse(msg.data);
        if (res.id === 1) {
            // Authorized
            socket.send(JSON.stringify({ id: 2, method: "mining.authorize", params: [config.walletId, "x"] }));
        } else if (res.method === "mining.notify") {
            currentJob = res.params;
            if (!mining) {
                mining = true;
                startMiningLoop();
            }
        }
    };

    socket.onerror = (err) => {
        self.postMessage({ type: 'error', data: 'WebSocket Error' });
    };

    socket.onclose = () => {
        mining = false;
        self.postMessage({ type: 'status', data: 'Disconnected' });
    };
}

function startMiningLoop() {
    if (!currentJob || !mining) return;

    // Simplified header construction for demonstration
    // Real NerdMiner logic involves merkle root derivation
    // We'll simulate a random-nonce search on a static block for the "joke" aspect
    // but with real hashing.
    
    const [jobId, prevHash, coinb1, coinb2, merkleBranch, version, nbits, ntime, cleanJobs] = currentJob;
    
    // Header Mock (Simplified for WASMir demo)
    const header = new Uint8Array(80);
    // ... fill header with job data ...
    
    let nonce = Math.floor(Math.random() * 0xFFFFFFFF);
    
    const loop = () => {
        if (!mining) return;
        
        for (let i = 0; i < 5000; i++) {
            nonce = (nonce + 1) >>> 0;
            // In a real miner, we'd put nonce in header[76-79] and hash
            // For now, we hash the nonce + job data to simulate work
            const hash = sha256d(new Uint8Array([...header, nonce & 0xFF, (nonce >> 8) & 0xFF, (nonce >> 16) & 0xFF, (nonce >> 24) & 0xFF]));
            
            hashesCount++;
            
            // Check if hash meets target (difficulty)
            // For NerdMiner, we look for leading zeros
            if (hash[0] === 0 && hash[1] === 0) { // Very simple mock target
                 self.postMessage({ type: 'share', data: { diff: 256, nonce } });
            }
        }
        
        const now = Date.now();
        if (now - lastTime > 1000) {
            const hashrate = (hashesCount / ((now - lastTime) / 1000));
            self.postMessage({ type: 'stats', data: { hashrate } });
            hashesCount = 0;
            lastTime = now;
        }
        
        setTimeout(loop, 0);
    };
    
    loop();
}
