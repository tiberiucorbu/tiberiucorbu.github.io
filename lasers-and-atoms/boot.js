// Loads the Go WASM bundle and hands control to Ebitengine.
//
// Shared by the local preview page and the published tibi.rocks page so the two
// cannot drift. Both pages must load wasm_exec.js before this script, and both
// must provide an element with id="boot-status".
//
// Ebitengine creates and owns its own <canvas>; this file never touches it.

const status = document.getElementById('boot-status');

function say(text, fatal) {
  if (!status) return;
  status.textContent = text;
  if (fatal) status.dataset.fatal = 'true';
}

function bytes(n) {
  return (n / 1048576).toFixed(1) + ' MB';
}

async function boot() {
  if (typeof Go !== 'function') {
    say('wasm_exec.js did not load', true);
    return;
  }
  if (!('WebAssembly' in window)) {
    say('this browser has no WebAssembly', true);
    return;
  }

  const go = new Go();

  try {
    const res = await fetch('game.wasm');
    if (!res.ok) {
      say(`game.wasm returned ${res.status}`, true);
      return;
    }

    // Report progress when the server sends a length. Pages serves the bundle
    // gzipped, so content-length is the compressed size and the bar is honest
    // about the download rather than the decompressed total.
    const total = Number(res.headers.get('content-length')) || 0;
    let bundle;
    if (total && res.body) {
      const reader = res.body.getReader();
      const chunks = [];
      let got = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        got += value.length;
        say(`loading ${bytes(got)} / ${bytes(total)}`);
      }
      bundle = new Blob(chunks).arrayBuffer();
      bundle = await bundle;
    } else {
      say('loading...');
      bundle = await res.arrayBuffer();
    }

    say('starting...');
    const mod = await WebAssembly.instantiate(bundle, go.importObject);
    if (status) status.remove();
    go.run(mod.instance);
  } catch (err) {
    say('failed to start: ' + err, true);
    throw err;
  }
}

boot();
