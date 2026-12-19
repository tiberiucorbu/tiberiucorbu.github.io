import {css, html, LitElement, nothing} from 'lit';
import '/website-commons/js/button.js';
import {FolderStore, generateFilename} from '/website-commons/js/folder-store.js';

const TOAST_BROADCAST_CHANNEL = new BroadcastChannel("toasts");

export class Share extends LitElement {
  static properties = {
    recording: {state: true},
    _settingsOpen: {state: true},
    _countdownActive: {state: true},
    _countdownValue: {state: true},
    _aspectRatio: {state: true},
    settings: {state: true},
    files: {state: true},
    devices: {state: true},
    _recordings: {state: true},
    _selectedRecording: {state: true},
    _rememberFolder: {state: true},
    _needsPermission: {state: true},
  };

  static styles = css`
    :host {
      display: block;
      font-family: system-ui, -apple-system, sans-serif;
    }

    #wrapper {
      display: flex;
      flex-direction: column;
      max-width: 1000px;
      margin: 0 auto;
      border: 1px solid var(--tc-border, #333);
      border-radius: 12px;
      background: var(--tc-bg-surface, #1a1a1a);
      color: var(--tc-text, #eee);
      box-shadow: 0 8px 30px rgba(0, 0, 0, 0.3);
      overflow: hidden;
    }

    .video-container {
      width: 100%;
      background: #000;
      position: relative;
      display: flex;
      align-items: center;
      justify-content: center;
      border-bottom: 1px solid #333;
      transition: aspect-ratio 0.3s ease;
      min-height: 200px;
    }

    video {
      width: 100%;
      height: 100%;
      object-fit: contain;
    }

    .controls {
      display: flex;
      padding: 16px 24px;
      gap: 16px;
      align-items: center;
      background: #222;
    }

    .settings-panel {
      padding: 20px 24px;
      border-top: 1px solid #333;
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
      gap: 24px;
      background: #1e1e1e;
    }

    .setting-item {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .setting-item label {
      font-size: 0.85em;
      color: #aaa;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }

    .checkbox-label {
      display: flex;
      align-items: center;
      gap: 10px;
      cursor: pointer;
      font-size: 0.95em;
    }

    .checkbox-label input {
      width: 18px;
      height: 18px;
      accent-color: var(--tc-accent, #4285F4);
    }

    select {
      background: #111;
      color: #fff;
      border: 1px solid #444;
      padding: 8px 12px;
      border-radius: 6px;
      font-size: 0.95em;
    }

    .countdown-overlay {
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      background: rgba(0,0,0,0.6);
      font-size: 100px;
      font-weight: 800;
      color: #fff;
      z-index: 10;
      backdrop-filter: blur(4px);
    }

    .recording-indicator {
      display: flex;
      align-items: center;
      gap: 8px;
      color: #ff4b2b;
      font-weight: bold;
      font-size: 0.9em;
      background: rgba(0,0,0,0.5);
      padding: 4px 12px;
      border-radius: 20px;
    }

    .dot {
      width: 10px;
      height: 10px;
      background: #ff4b2b;
      border-radius: 50%;
      animation: pulse 1s infinite;
    }

    @keyframes pulse {
      0% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.4; transform: scale(1.1); }
      100% { opacity: 1; transform: scale(1); }
    }

    .recordings-section {
        margin: 20px auto;
        max-width: 1000px;
    }

    .recordings-header {
        font-size: 0.9em;
        color: #888;
        margin-bottom: 8px;
        text-transform: uppercase;
    }

    .recordings-list {
        display: flex;
        flex-direction: column;
        gap: 8px;
        max-height: 200px;
        overflow-y: auto;
        background: #111;
        padding: 8px;
        border-radius: 8px;
        border: 1px solid #333;
    }

    .recording-item {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding: 10px 16px;
        background: #222;
        border-radius: 6px;
        font-size: 0.9em;
        cursor: pointer;
        transition: background 0.2s;
    }

    .recording-item:hover {
        background: #2a2a2a;
    }

    .recording-item.active {
        border-left: 4px solid var(--tc-accent, #4285F4);
        background: #2a2a2a;
    }
  `;

  constructor() {
    super();
    this.files = [];
    this.devices = [];
    this._recordings = [];
    this._selectedRecording = null;
    this._rememberFolder = localStorage.getItem('screen-recorder-remember-folder') === 'true';
    this._needsPermission = false;
    this.recording = false;
    this._settingsOpen = false;
    this._countdownActive = false;
    this._countdownValue = 0;
    this._aspectRatio = '16 / 9';
    this.settings = {
        format: 'mp4',
        countdown: true,
        prefillFilename: true,
        selectedAudioDevices: []
    };
    this.folderHandle = null;
  }

  async firstUpdated() {
    await this._enumerateDevices(false);
    
    // Try restoring folder handle
    const handle = await FolderStore.getHandle();
    if (handle) {
        this.folderHandle = handle;
        if (await FolderStore.verifyPermission(handle)) {
            await this._refreshRecordings();
        } else {
            this._needsPermission = true;
        }
    }
  }

  async _enumerateDevices(requestPermission = false) {
    try {
        if (requestPermission) {
            const probe = await navigator.mediaDevices.getUserMedia({ audio: true });
            probe.getTracks().forEach(t => t.stop());
        }
        const devices = await navigator.mediaDevices.enumerateDevices();
        this.devices = devices.filter(d => d.kind === 'audioinput');
    } catch (err) {
        console.error('Error listing devices:', err);
    }
  }

  render() {
    return html`
      <div id="wrapper">
        <div class="video-container" style="aspect-ratio: ${this._aspectRatio}">
          <video id="video" ?controls=${!this.recording} muted></video>
          ${this._countdownActive ? html`<div class="countdown-overlay">${this._countdownValue}</div>` : nothing}
          ${this.recording ? html`
            <div style="position: absolute; top: 16px; right: 16px; z-index: 5;">
              <div class="recording-indicator">
                <div class="dot"></div>
                REC
              </div>
            </div>
          ` : nothing}
        </div>
        
        <div class="controls">
          ${this.recording ? html`
            <tc-button variant="danger" @click="${this.stop}">⏹ Stop Recording</tc-button>
          ` : html`
            <tc-button variant="primary" @click="${this.record}" ?disabled="${this._countdownActive}">⏺ Start Recording</tc-button>
            <tc-button variant="secondary" @click="${this._toggleSettings}" ?disabled="${this._countdownActive}">⚙ Settings</tc-button>
          `}
        </div>

        ${this._settingsOpen && !this.recording ? html`
          <div class="settings-panel">
            <div class="setting-item">
              <label>Output Format</label>
              <select @change=${e => this._updateSetting('format', e.target.value)}>
                <option value="mp4" ?selected=${this.settings.format === 'mp4'}>MP4 (H.264/AVC)</option>
                <option value="webm" ?selected=${this.settings.format === 'webm'}>WebM (VP8/VP9)</option>
              </select>
            </div>
            
            <div class="setting-item">
              <label>Filename Options</label>
              <label class="checkbox-label">
                <input type="checkbox" ?checked=${this.settings.prefillFilename} 
                       @change=${e => this._updateSetting('prefillFilename', e.target.checked)}>
                Prefill with [current-datetime]
              </label>
            </div>

            <div class="setting-item">
              <label>Preparation</label>
              <label class="checkbox-label">
                <input type="checkbox" ?checked=${this.settings.countdown} 
                       @change=${e => this._updateSetting('countdown', e.target.checked)}>
                3-second countdown
              </label>
            </div>
            
            <div class="setting-item">
                <label>Storage</label>
                <div style="display: flex; flex-direction: column; gap: 4px;">
                    <tc-button variant="${this._needsPermission ? 'warning' : 'secondary'}" @click=${this._needsPermission ? this._grantPermission : this._changeFolder} style="--tc-button-height: 36px;">
                        ${this.folderHandle ? (this._needsPermission ? '🔑 Grant Permission' : `📁 ${this.folderHandle.name}`) : 'Select Save Folder'}
                    </tc-button>
                    <label class="checkbox-label" style="font-size: 0.75em; color: #888;">
                        <input type="checkbox" ?checked=${this._rememberFolder} @change=${this._toggleRememberFolder}> Remember Folder
                    </label>
                </div>
            </div>

            <div class="setting-item">
                <label>Offline Storage</label>
                <div style="display: flex; flex-direction: column; gap: 4px;">
                    <tc-button variant="danger" @click=${this._clearSwCaches} style="--tc-button-height: 36px;">
                        🗑️ Remove SW Caches
                    </tc-button>
                    <span style="font-size: 0.75em; color: #888;">Clear Service Worker offline caches</span>
                </div>
            </div>

            <div class="setting-item" style="grid-column: 1 / -1;">
                <label>Audio Sources</label>
                <div style="display: flex; flex-direction: column; gap: 8px; margin-top: 4px;">
                    <label class="checkbox-label">
                        <input type="checkbox" checked disabled>
                        System Audio / Screen Share Audio
                    </label>
                    ${this.devices.some(d => d.label) ? this.devices.map(d => html`
                        <label class="checkbox-label">
                            <input type="checkbox" 
                                   ?checked=${this.settings.selectedAudioDevices.includes(d.deviceId)}
                                   @change=${e => this._toggleAudioDevice(d.deviceId, e.target.checked)}>
                            🎙️ ${d.label || 'Unknown Microphone'}
                        </label>
                    `) : html`
                        <tc-button variant="secondary" @click=${() => this._enumerateDevices(true)} style="--tc-button-height: 34px; align-self: flex-start;">
                            🎙️ Detect Microphones
                        </tc-button>
                    `}
                </div>
            </div>
          </div>
        ` : nothing}
      </div>

      ${this.folderHandle ? html`
        <div class="recordings-section">
            <div class="recordings-header">Previous Recordings</div>
            <div class="recordings-list">
                ${this._recordings.map(rec => html`
                    <div class="recording-item ${this._selectedRecording === rec ? 'active' : ''}" @click=${() => this._playRecording(rec)}>
                        <span>📄 ${rec.name}</span>
                        <span>▶</span>
                    </div>
                `)}
                ${this._recordings.length === 0 ? html`<div style="color: #555; padding: 12px; text-align: center;">No recordings found in folder.</div>` : nothing}
            </div>
        </div>
      ` : nothing}
    `;
  }

  _toggleAudioDevice(deviceId, checked) {
    let selected = [...this.settings.selectedAudioDevices];
    if (checked) {
        selected.push(deviceId);
    } else {
        selected = selected.filter(id => id !== deviceId);
    }
    this._updateSetting('selectedAudioDevices', selected);
  }

  _updateSetting(key, value) {
    this.settings = { ...this.settings, [key]: value };
  }

  _toggleSettings() {
    this._settingsOpen = !this._settingsOpen;
  }

  async _clearSwCaches() {
    if (!confirm('Are you sure you want to remove all Service Worker offline caches?')) return;
    try {
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map(k => caches.delete(k)));
      }
      if ('serviceWorker' in navigator) {
        if (navigator.serviceWorker.controller) {
          navigator.serviceWorker.controller.postMessage({ type: 'CLEAR_CACHES' });
        }
        const regs = await navigator.serviceWorker.getRegistrations();
        for (const reg of regs) {
          await reg.update().catch(() => {});
        }
      }
      alert('All Service Worker caches have been removed successfully!');
    } catch (err) {
      console.error('Failed to clear SW caches:', err);
      alert('Failed to clear SW caches: ' + err.message);
    }
  }

  async _changeFolder() {
    try {
        this.folderHandle = await window.showDirectoryPicker();
        if (this._rememberFolder) {
            await FolderStore.setHandle(this.folderHandle);
        }
        this._needsPermission = false;
        await this._refreshRecordings();
        this.requestUpdate();
    } catch (e) {
        console.warn('Folder selection cancelled', e);
    }
  }

  async _toggleRememberFolder(e) {
    this._rememberFolder = e.target.checked;
    localStorage.setItem('screen-recorder-remember-folder', this._rememberFolder);
    if (this._rememberFolder && this.folderHandle) {
        await FolderStore.setHandle(this.folderHandle);
    } else if (!this._rememberFolder) {
        await FolderStore.clearHandle();
    }
  }

  async _grantPermission() {
    const granted = await FolderStore.verifyPermission(this.folderHandle, true);
    if (granted) {
        this._needsPermission = false;
        await this._refreshRecordings();
    }
  }

  async _refreshRecordings() {
    if (!this.folderHandle) return;
    const recordings = [];
    try {
        for await (const entry of this.folderHandle.values()) {
            if (entry.kind === 'file' && (entry.name.endsWith('.mp4') || entry.name.endsWith('.webm'))) {
                recordings.push(entry);
            }
        }
    } catch (err) {
        console.error('Error refreshing recordings:', err);
    }
    this._recordings = recordings.sort((a, b) => b.name.localeCompare(a.name));
  }

  async _playRecording(handle) {
    const videoElement = this.shadowRoot.getElementById('video');
    const file = await handle.getFile();
    const url = URL.createObjectURL(file);
    videoElement.srcObject = null;
    videoElement.src = url;
    videoElement.play();
    this._selectedRecording = handle;
  }

  async _selectFile(filename) {
    if (!this.folderHandle) {
      this.folderHandle = await window.showDirectoryPicker();
      await this._refreshRecordings();
    }
    const fileHandle = await this.folderHandle.getFileHandle(filename, {create: true});
    const writableStream = await fileHandle.createWritable();
    return {writableStream, fileHandle};
  }

  _generateFilename() {
    const ext = this.settings.format === 'mp4' ? 'mp4' : 'webm';
    return generateFilename('recording', ext);
  }

  async record() {
    try {
      if (!this.folderHandle) {
        await this._changeFolder();
        if (!this.folderHandle) return;
      }

      if (this._needsPermission) {
        const granted = await FolderStore.verifyPermission(this.folderHandle, true);
        if (!granted) return;
        this._needsPermission = false;
        await this._refreshRecordings();
      }

      const displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: { cursor: "always" },
        audio: true
      });

      // Get additional audio sources
      const audioStreams = [];
      for (const deviceId of this.settings.selectedAudioDevices) {
        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                audio: { deviceId: { exact: deviceId } }
            });
            audioStreams.push(stream);
        } catch (err) {
            console.warn(`Failed to get audio from device ${deviceId}:`, err);
        }
      }

      // Mix audio sources
      let finalAudioTrack = null;
      if (audioStreams.length > 0 || displayStream.getAudioTracks().length > 0) {
        const audioCtx = new AudioContext();
        const dest = audioCtx.createMediaStreamDestination();
        
        // Add screen audio
        displayStream.getAudioTracks().forEach(track => {
            const source = audioCtx.createMediaStreamSource(new MediaStream([track]));
            source.connect(dest);
        });

        // Add mic audio
        audioStreams.forEach(stream => {
            const source = audioCtx.createMediaStreamSource(stream);
            source.connect(dest);
        });

        finalAudioTrack = dest.stream.getAudioTracks()[0];
      }

      // Combine into final stream
      const videoTrack = displayStream.getVideoTracks()[0];
      const tracks = [videoTrack];
      if (finalAudioTrack) tracks.push(finalAudioTrack);
      
      this.stream = new MediaStream(tracks);

      // Adjust layout to match screen proportion
      const settings = videoTrack.getSettings();
      if (settings.width && settings.height) {
          this._aspectRatio = `${settings.width} / ${settings.height}`;
      }

      // Handle external stop (e.g. browser "Stop Sharing" button)
      videoTrack.onended = () => this.stop();

      const filename = this._generateFilename();
      
      const {writableStream, fileHandle} = await this._selectFile(filename);
      this.writableStream = writableStream;
      this.fileHandle = fileHandle;

      const videoElement = this.shadowRoot.getElementById('video');
      videoElement.src = '';
      videoElement.srcObject = this.stream;
      videoElement.play();

      if (this.settings.countdown) {
          this._countdownActive = true;
          for (this._countdownValue = 3; this._countdownValue > 0; this._countdownValue--) {
              this.requestUpdate();
              await new Promise(r => setTimeout(r, 1000));
          }
          this._countdownActive = false;
      }

      const mimeType = this.settings.format === 'mp4' ? 'video/mp4' : 'video/webm;codecs=vp8,opus';
      const actualMime = MediaRecorder.isTypeSupported(mimeType) ? mimeType : 'video/webm';
      
      const options = {
        mimeType: actualMime,
        videoBitsPerSecond: 5000000,
      };

      this.mediaRecorder = new MediaRecorder(this.stream, options);
      
      this.mediaRecorder.ondataavailable = async (event) => {
        if (event.data.size > 0 && this.writableStream) {
            this.writableStream.write(event.data);
        }
      };

      this.mediaRecorder.onstop = async () => {
        if (this.writableStream) {
            await this.writableStream.close();
            this.writableStream = null;
        }
        this.recording = false;
        
        // Stop all tracks
        if (this.stream) {
            this.stream.getTracks().forEach(t => t.stop());
        }
        displayStream.getTracks().forEach(t => t.stop());
        audioStreams.forEach(s => s.getTracks().forEach(t => t.stop()));
        
        this.files = [{ name: this.fileHandle.name }, ...this.files];
        await this._refreshRecordings();
        TOAST_BROADCAST_CHANNEL.postMessage({title: `✅ Saved: ${this.fileHandle.name}`});
      };

      this.mediaRecorder.start(1000); // chunk every second
      this.recording = true;
      this._settingsOpen = false;

    } catch (err) {
      console.error('Recording failed:', err);
      if (err.name !== 'NotAllowedError') {
          TOAST_BROADCAST_CHANNEL.postMessage({title: `❌ Error: ${err.message}`});
      }
      this.recording = false;
    }
  }

  stop() {
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      this.mediaRecorder.stop();
    }
  }
}

customElements.get('tc-share') || customElements.define('tc-share', Share);
