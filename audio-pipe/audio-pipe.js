import {css, html, LitElement, nothing} from 'lit';
import '/website-commons/js/button.js';
import {FolderStore, generateFilename} from '/website-commons/js/folder-store.js';

const TOAST_BROADCAST_CHANNEL = new BroadcastChannel("toasts");

export class AudioPipe extends LitElement {
    static properties = {
        recording: {state: true},
        duration: {state: true},
        transcript: {state: true},
        devices: {state: true},
        outputDevices: {state: true},
        selectedDeviceId: {state: true},
        selectedOutputDeviceId: {state: true},
        _settingsOpen: {state: true},
        _audioLevel: {state: true},
        settings: {state: true},
        _recordings: {state: true},
        _playbackUrl: {state: true},
        _selectedRecording: {state: true},
        _rememberFolder: {state: true},
        _needsPermission: {state: true},
        _micPermissionGranted: {state: true},
    };

    static styles = css`
        :host {
            display: block;
            font-family: system-ui, -apple-system, sans-serif;
            max-width: 800px;
            margin: 0 auto;
        }

        .container {
            background: var(--tc-bg-surface, #1a1a1a);
            border: 1px solid var(--tc-border, #333);
            border-radius: 12px;
            padding: 24px;
            display: flex;
            flex-direction: column;
            gap: 20px;
            box-shadow: 0 8px 30px rgba(0, 0, 0, 0.3);
        }

        .header {
            display: flex;
            justify-content: space-between;
            align-items: center;
        }

        .timer {
            font-family: 'Courier New', Courier, monospace;
            font-size: 2.5em;
            font-weight: bold;
            color: #eee;
            background: #000;
            padding: 10px 20px;
            border-radius: 8px;
            border: 1px solid #444;
            display: flex;
            align-items: center;
            gap: 15px;
            position: relative;
            overflow: hidden;
        }

        .level-meter {
            position: absolute;
            bottom: 0;
            left: 0;
            height: 4px;
            background: var(--tc-accent, #4285F4);
            transition: width 0.1s ease;
            box-shadow: 0 0 10px var(--tc-accent, #4285F4);
        }

        .rec-dot {
            width: 15px;
            height: 15px;
            background: #ff4b2b;
            border-radius: 50%;
            animation: pulse 1s infinite;
        }

        @keyframes pulse {
            0% { opacity: 1; }
            50% { opacity: 0.3; }
            100% { opacity: 1; }
        }

        .controls {
            display: flex;
            gap: 12px;
            align-items: center;
            flex-wrap: wrap;
        }

        .settings-panel {
            padding: 20px;
            border: 1px solid #333;
            border-radius: 8px;
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
            gap: 20px;
            background: #1e1e1e;
        }

        .setting-item {
            display: flex;
            flex-direction: column;
            gap: 8px;
        }

        .setting-item label {
            font-size: 0.8em;
            color: #888;
            text-transform: uppercase;
        }

        .checkbox-label {
            display: flex;
            align-items: center;
            gap: 10px;
            cursor: pointer;
            font-size: 0.9em;
            color: #eee;
        }

        select {
            background: #111;
            color: #eee;
            border: 1px solid #444;
            padding: 8px;
            border-radius: 6px;
        }

        .transcript-area {
            background: #111;
            border: 1px solid #333;
            border-radius: 8px;
            height: 250px;
            overflow-y: auto;
            padding: 15px;
            display: flex;
            flex-direction: column;
            gap: 10px;
            font-size: 0.95em;
            line-height: 1.5;
            color: #ccc;
        }

        .transcript-entry {
            display: flex;
            gap: 12px;
        }

        .timestamp {
            color: var(--tc-accent, #4285F4);
            font-family: monospace;
            font-weight: bold;
            min-width: 70px;
        }

        .text {
            word-break: break-word;
        }

        .current-partial {
            color: #888;
            font-style: italic;
        }

        .recordings-section {
            margin-top: 10px;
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
            max-height: 150px;
            overflow-y: auto;
            background: #111;
            padding: 8px;
            border-radius: 6px;
            border: 1px solid #333;
        }

        .recording-item {
            display: flex;
            justify-content: space-between;
            align-items: center;
            padding: 6px 10px;
            background: #222;
            border-radius: 4px;
            font-size: 0.85em;
            cursor: pointer;
            transition: background 0.2s;
        }

        .recording-item:hover {
            background: #2a2a2a;
        }

        .recording-item.active {
            border-left: 3px solid var(--tc-accent, #4285F4);
            background: #2a2a2a;
        }

        .playback-controls {
            margin-top: 12px;
            background: #111;
            padding: 8px;
            border-radius: 6px;
            border: 1px solid #333;
            display: flex;
            flex-direction: column;
            gap: 8px;
        }

        audio {
            width: 100%;
            height: 32px;
        }

        @media (max-width: 600px) {
            .timer { font-size: 1.8em; }
        }
    `;

    constructor() {
        super();
        this.recording = false;
        this.duration = 0;
        this.transcript = [];
        this.devices = [];
        this.outputDevices = [];
        this.selectedDeviceId = '';
        this.selectedOutputDeviceId = '';
        this._settingsOpen = false;
        this._audioLevel = 0;
        this._recordings = [];
        this._playbackUrl = '';
        this._selectedRecording = null;
        this._rememberFolder = localStorage.getItem('audio-pipe-remember-folder') === 'true';
        this._needsPermission = false;
        this.settings = {
            format: 'wav',
            monitor: false,
            liveTranscription: false,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
        };
        this._micPermissionGranted = false;
        this._timerInterval = null;
        this._startTime = 0;
        this._recognition = null;
        this._mediaRecorder = null;
        this._folderHandle = null;
        this._audioCtx = null;
        this._analyzer = null;
        this._monitorNode = null;
        this._stream = null;
        this._sourceNode = null;
        this._gainNode = null;
        this._levelMeterActive = false;
    }

    async firstUpdated() {
        await this._enumerateDevices(false);
        this._initSpeechRecognition();
        
        // Create hidden audio element for robust monitoring
        this._monitorAudio = document.createElement('audio');
        this._monitorAudio.muted = false;
        this._monitorAudio.autoplay = true;

        // Try restoring folder handle
        const handle = await FolderStore.getHandle();
        if (handle) {
            this._folderHandle = handle;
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
                this._micPermissionGranted = true;
            }
            const devices = await navigator.mediaDevices.enumerateDevices();
            this.devices = devices.filter(d => d.kind === 'audioinput');
            this.outputDevices = devices.filter(d => d.kind === 'audiooutput');
            if (this.devices.some(d => d.label)) this._micPermissionGranted = true;
            
            if (this.devices.length > 0 && !this.selectedDeviceId) this.selectedDeviceId = this.devices[0].deviceId;
            if (this.outputDevices.length > 0 && !this.selectedOutputDeviceId) this.selectedOutputDeviceId = this.outputDevices[0].deviceId;
            
        } catch (err) {
            console.error('Error listing devices:', err);
            if (requestPermission) {
                TOAST_BROADCAST_CHANNEL.postMessage({ title: '❌ Microphone access denied' });
            }
        }
    }

    _initSpeechRecognition() {
        const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SpeechRecognition) return;

        this._recognition = new SpeechRecognition();
        this._recognition.continuous = true;
        this._recognition.interimResults = true;
        this._recognition.lang = 'en-US';

        this._recognition.onresult = (event) => {
            let interimTranscript = '';
            for (let i = event.resultIndex; i < event.results.length; ++i) {
                if (event.results[i].isFinal) {
                    const text = event.results[i][0].transcript.trim();
                    if (text) this._addTranscriptEntry(text);
                } else {
                    interimTranscript += event.results[i][0].transcript;
                }
            }
            this._currentInterim = interimTranscript;
            this.requestUpdate();
            this._scrollToBottom();
        };
    }

    _updateSetting(key, value) {
        this.settings = { ...this.settings, [key]: value };
        
        // Immediate resume on user gesture
        if (this._audioCtx) {
            this._audioCtx.resume().catch(e => console.warn('Context resume failed', e));
        }

        if (key === 'monitor') {
            this._handleLiveListeningChange();
        }

        // Restart pipeline if constraints change and we're active
        if (['echoCancellation', 'noiseSuppression', 'autoGainControl'].includes(key)) {
            if (this.recording || this.settings.monitor) {
                this._startAudioPipeline();
            }
        }
    }

    async _handleLiveListeningChange() {
        if (this.settings.monitor) {
            await this._startAudioPipeline();
        } else {
            this._updateAudioConnections();
        }
    }

    async _onInputDeviceChange(deviceId) {
        this.selectedDeviceId = deviceId;
        if (this.recording || this.settings.monitor) {
            await this._startAudioPipeline();
        }
    }

    async _onOutputDeviceChange(deviceId) {
        this.selectedOutputDeviceId = deviceId;
        
        // Try routing AudioContext (Chrome 110+)
        if (this._audioCtx && typeof this._audioCtx.setSinkId === 'function') {
            try {
                await this._audioCtx.setSinkId(this.selectedOutputDeviceId);
            } catch (err) {
                console.warn('AudioContext.setSinkId failed:', err);
            }
        }
        
        // Try routing Monitoring Audio Element (better support in some browsers)
        if (this._monitorAudio && typeof this._monitorAudio.setSinkId === 'function') {
            try {
                await this._monitorAudio.setSinkId(this.selectedOutputDeviceId);
            } catch (err) {
                console.warn('AudioElement.setSinkId failed:', err);
            }
        }
    }

    async _startAudioPipeline() {
        try {
            if (this._stream) {
                this._stream.getTracks().forEach(t => t.stop());
            }
            
            // Apply user-defined constraints
            this._stream = await navigator.mediaDevices.getUserMedia({
                audio: { 
                    deviceId: this.selectedDeviceId ? { exact: this.selectedDeviceId } : undefined,
                    echoCancellation: this.settings.echoCancellation,
                    noiseSuppression: this.settings.noiseSuppression,
                    autoGainControl: this.settings.autoGainControl
                }
            });

            if (!this._audioCtx) {
                this._audioCtx = new (window.AudioContext || window.webkitAudioContext)({
                    latencyHint: 'interactive'
                });
            }
            if (this._audioCtx.state === 'suspended') {
                await this._audioCtx.resume();
            }

            // Rebuild nodes
            if (this._sourceNode) this._sourceNode.disconnect();
            this._sourceNode = this._audioCtx.createMediaStreamSource(this._stream);

            if (!this._analyzer) {
                this._analyzer = this._audioCtx.createAnalyser();
                this._analyzer.fftSize = 256;
            }
            
            if (!this._gainNode) {
                this._gainNode = this._audioCtx.createGain();
                this._gainNode.gain.value = 1.0;
            }

            this._sourceNode.connect(this._analyzer);
            this._sourceNode.connect(this._gainNode);

            // Also attach stream to audio element for monitoring
            if (this._monitorAudio) {
                this._monitorAudio.srcObject = this._stream;
            }

            this._updateAudioConnections();
            this._startLevelMeter();

        } catch (err) {
            console.error('Failed to start audio pipeline:', err);
            this._updateSetting('monitor', false);
            TOAST_BROADCAST_CHANNEL.postMessage({ title: `❌ Audio Error: ${err.message}` });
        }
    }

    _updateAudioConnections() {
        if (!this._sourceNode || !this._audioCtx) return;

        if (this.settings.monitor) {
            // Use AudioContext destination for monitoring
            this._gainNode.connect(this._audioCtx.destination);
            
            // Play monitoring audio element as redundant/primary path
            if (this._monitorAudio) {
                this._monitorAudio.play().catch(e => console.warn('Monitor play failed', e));
            }
            
            this._onOutputDeviceChange(this.selectedOutputDeviceId);
        } else {
            try {
                this._gainNode.disconnect(this._audioCtx.destination);
                if (this._monitorAudio) this._monitorAudio.pause();
            } catch (e) {}
        }

        if (!this.recording && !this.settings.monitor) {
            this._stopAudioPipeline();
        }
    }

    _stopAudioPipeline() {
        if (this.recording || this.settings.monitor) return;
        
        if (this._stream) {
            this._stream.getTracks().forEach(t => t.stop());
            this._stream = null;
        }
        if (this._monitorAudio) {
            this._monitorAudio.srcObject = null;
        }
        if (this._sourceNode) {
            this._sourceNode.disconnect();
            this._sourceNode = null;
        }
        this._audioLevel = 0;
    }

    _startLevelMeter() {
        if (this._levelMeterActive) return;
        this._levelMeterActive = true;

        const bufferLength = this._analyzer.frequencyBinCount;
        const dataArray = new Uint8Array(bufferLength);

        const updateLevel = () => {
            if (!this._stream || (!this.recording && !this.settings.monitor)) {
                this._levelMeterActive = false;
                this._audioLevel = 0;
                this.requestUpdate();
                return;
            }

            this._analyzer.getByteFrequencyData(dataArray);
            let sum = 0;
            for (let i = 0; i < bufferLength; i++) sum += dataArray[i];
            this._audioLevel = (sum / bufferLength) / 255;
            this.requestUpdate();
            requestAnimationFrame(updateLevel);
        };
        requestAnimationFrame(updateLevel);
    }

    async startRecording() {
        if (!this._folderHandle) {
            await this._selectFolder();
            if (!this._folderHandle) return;
        }

        if (this._needsPermission) {
            const granted = await FolderStore.verifyPermission(this._folderHandle, true);
            if (!granted) return;
            this._needsPermission = false;
            await this._refreshRecordings();
        }

        try {
            if (!this._stream) {
                await this._startAudioPipeline();
                if (!this._micPermissionGranted) await this._enumerateDevices(false);
            }

            if (!this._stream) {
                throw new Error('Microphone stream not available');
            }

            this.recording = true;
            this.duration = 0;
            this.transcript = [];
            this._startTime = Date.now();

            const ext = this.settings.format === 'wav' ? 'wav' : (this.settings.format === 'mp3' ? 'mp3' : 'webm');
            
            this._audioFilename = generateFilename('audio', ext);
            this._transcriptFilename = generateFilename('transcript', 'txt');

            const audioFileHandle = await this._folderHandle.getFileHandle(this._audioFilename, { create: true });
            this._audioWritable = await audioFileHandle.createWritable();

            const transcriptFileHandle = await this._folderHandle.getFileHandle(this._transcriptFilename, { create: true });
            this._transcriptWritable = await transcriptFileHandle.createWritable();

            const mimeType = this.settings.format === 'mp3' ? 'audio/mpeg' : (this.settings.format === 'wav' ? 'audio/wav' : 'audio/webm');
            const actualMime = MediaRecorder.isTypeSupported(mimeType) ? mimeType : 'audio/webm';

            this._mediaRecorder = new MediaRecorder(this._stream, { mimeType: actualMime });
            this._mediaRecorder.ondataavailable = (e) => {
                if (e.data.size > 0 && this._audioWritable) {
                    this._audioWritable.write(e.data);
                }
            };
            this._mediaRecorder.onstop = async () => {
                if (this._audioWritable) await this._audioWritable.close();
                let fullTranscript = this.transcript.map(e => `[${e.timestamp}] ${e.text}`).join('\n');
                if (this._transcriptWritable) {
                    await this._transcriptWritable.write(fullTranscript);
                    await this._transcriptWritable.close();
                }
                
                if (!this.settings.monitor) {
                    this._stopAudioPipeline();
                }
                
                TOAST_BROADCAST_CHANNEL.postMessage({ title: `✅ Saved to ${this._folderHandle.name}` });
                this._refreshRecordings();
            };

            this._mediaRecorder.start(1000);
            this._timerInterval = setInterval(() => {
                this.duration = Math.floor((Date.now() - this._startTime) / 1000);
            }, 1000);

            this._recognitionActive = false;
            if (this._recognition && this.settings.liveTranscription) {
                this._recognition.start();
                this._recognitionActive = true;
            }
            this._settingsOpen = false;

        } catch (err) {
            console.error('Start recording failed:', err);
            TOAST_BROADCAST_CHANNEL.postMessage({ title: `❌ Error: ${err.message}` });
            this.recording = false;
        }
    }

    async stopRecording() {
        this.recording = false;
        clearInterval(this._timerInterval);
        if (this._mediaRecorder) this._mediaRecorder.stop();
        if (this._recognition && this._recognitionActive) {
            try { this._recognition.stop(); } catch { /* ignore */ }
            this._recognitionActive = false;
        }
    }

    _addTranscriptEntry(text) {
        const elapsed = Date.now() - this._startTime;
        const entry = {
            timestamp: this._formatTime(Math.floor(elapsed / 1000)),
            text
        };
        this.transcript = [...this.transcript, entry];
    }

    _formatTime(seconds) {
        const h = Math.floor(seconds / 3600);
        const m = Math.floor((seconds % 3600) / 60);
        const s = seconds % 60;
        return [h, m, s].map(v => String(v).padStart(2, '0')).join(':');
    }

    _scrollToBottom() {
        const area = this.shadowRoot.querySelector('.transcript-area');
        if (area) area.scrollTop = area.scrollHeight;
    }

    async _selectFolder() {
        try {
            this._folderHandle = await window.showDirectoryPicker();
            if (this._rememberFolder) {
                await FolderStore.setHandle(this._folderHandle);
            }
            this._needsPermission = false;
            await this._refreshRecordings();
            this.requestUpdate();
        } catch (err) {
            console.warn('Folder selection cancelled');
        }
    }

    async _toggleRememberFolder(e) {
        this._rememberFolder = e.target.checked;
        localStorage.setItem('audio-pipe-remember-folder', this._rememberFolder);
        if (this._rememberFolder && this._folderHandle) {
            await FolderStore.setHandle(this._folderHandle);
        } else if (!this._rememberFolder) {
            await FolderStore.clearHandle();
        }
    }

    async _grantPermission() {
        const granted = await FolderStore.verifyPermission(this._folderHandle, true);
        if (granted) {
            this._needsPermission = false;
            await this._refreshRecordings();
        }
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

    async _refreshRecordings() {
        if (!this._folderHandle) return;
        const recordings = [];
        try {
            for await (const entry of this._folderHandle.values()) {
                if (entry.kind === 'file' && (entry.name.endsWith('.wav') || entry.name.endsWith('.mp3') || entry.name.endsWith('.webm'))) {
                    recordings.push(entry);
                }
            }
        } catch (err) {
            console.error('Error refreshing recordings:', err);
        }
        this._recordings = recordings.sort((a, b) => b.name.localeCompare(a.name));
    }

    async _playRecording(handle) {
        if (this._playbackUrl) {
            URL.revokeObjectURL(this._playbackUrl);
        }
        const file = await handle.getFile();
        this._playbackUrl = URL.createObjectURL(file);
        this._selectedRecording = handle;
    }

    render() {
        return html`
            <div class="container">
                <div class="header">
                    <div class="timer">
                        ${this.recording ? html`<div class="rec-dot"></div>` : nothing}
                        ${this._formatTime(this.duration)}
                        <div class="level-meter" style="width: ${this._audioLevel * 100}%"></div>
                    </div>
                    <div style="display: flex; flex-direction: column; align-items: flex-end; gap: 4px;">
                        <tc-button variant="${this._needsPermission ? 'warning' : 'secondary'}" @click=${this._needsPermission ? this._grantPermission : this._selectFolder} ?disabled=${this.recording}>
                            ${this._folderHandle ? (this._needsPermission ? '🔑 Grant Permission' : `📁 ${this._folderHandle.name}`) : 'Select Folder'}
                        </tc-button>
                        <label class="checkbox-label" style="font-size: 0.75em; color: #888;">
                            <input type="checkbox" ?checked=${this._rememberFolder} @change=${this._toggleRememberFolder}> Remember Folder
                        </label>
                    </div>
                </div>

                <div class="controls">
                    <div style="flex: 2; display: flex; flex-direction: column; gap: 8px;">
                        <div style="display: flex; gap: 8px; align-items: center;">
                            <select style="flex: 1;" @change=${e => this._onInputDeviceChange(e.target.value)} ?disabled=${this.recording}>
                                ${this.devices.length === 0 ? html`<option value="">🎙️ Default Microphone</option>` : nothing}
                                ${this.devices.map(d => html`<option value="${d.deviceId}" ?selected=${d.deviceId === this.selectedDeviceId}>🎙️ ${d.label || 'Default Microphone'}</option>`)}
                            </select>
                            ${!this._micPermissionGranted ? html`
                                <tc-button variant="secondary" @click=${() => this._enumerateDevices(true)} ?disabled=${this.recording} title="Request microphone permission to list available devices">
                                    🎙️ Detect Mics
                                </tc-button>
                            ` : nothing}
                        </div>
                        <label class="checkbox-label" style="margin-left: 4px;">
                            <input type="checkbox" ?checked=${this.settings.monitor} 
                                   @change=${e => this._updateSetting('monitor', e.target.checked)}>
                            Live Listening (Hear Mic)
                        </label>
                        ${this._recognition ? html`
                            <label class="checkbox-label" style="margin-left: 4px;" title="Optional: uses your browser's SpeechRecognition API (in Chrome, audio is sent to Google servers). Leave unchecked to stay 100% offline.">
                                <input type="checkbox" ?checked=${this.settings.liveTranscription} ?disabled=${this.recording}
                                       @change=${e => this._updateSetting('liveTranscription', e.target.checked)}>
                                Live Transcription (Browser STT — sends audio to Google in Chrome)
                            </label>
                        ` : nothing}
                    </div>
                    
                    ${this.recording ? html`
                        <tc-button variant="danger" @click=${this.stopRecording}>⏹ Stop</tc-button>
                    ` : html`
                        <tc-button variant="primary" @click=${this.startRecording}>⏺ Start</tc-button>
                        <tc-button variant="secondary" @click=${() => this._settingsOpen = !this._settingsOpen}>⚙ Settings</tc-button>
                    `}
                </div>

                ${this._settingsOpen && !this.recording ? html`
                    <div class="settings-panel">
                        <div class="setting-item">
                            <label>Output Format</label>
                            <select @change=${e => this._updateSetting('format', e.target.value)}>
                                <option value="wav" ?selected=${this.settings.format === 'wav'}>WAV (Lossless)</option>
                                <option value="mp3" ?selected=${this.settings.format === 'mp3'}>MP3 (Compressed)</option>
                                <option value="webm" ?selected=${this.settings.format === 'webm'}>WebM (Native)</option>
                            </select>
                        </div>

                        <div class="setting-item">
                            <label>Listening Output Device</label>
                            <select @change=${e => this._onOutputDeviceChange(e.target.value)} ?disabled=${!this.settings.monitor}>
                                ${this.outputDevices.map(d => html`<option value="${d.deviceId}" ?selected=${d.deviceId === this.selectedOutputDeviceId}>🔊 ${d.label || 'Default Output'}</option>`)}
                            </select>
                        </div>

                        <div class="setting-item">
                            <label>Audio Processing</label>
                            <label class="checkbox-label">
                                <input type="checkbox" ?checked=${this.settings.echoCancellation} 
                                       @change=${e => this._updateSetting('echoCancellation', e.target.checked)}>
                                Echo Cancellation
                            </label>
                            <label class="checkbox-label">
                                <input type="checkbox" ?checked=${this.settings.noiseSuppression} 
                                       @change=${e => this._updateSetting('noiseSuppression', e.target.checked)}>
                                Noise Suppression
                            </label>
                            <label class="checkbox-label">
                                <input type="checkbox" ?checked=${this.settings.autoGainControl} 
                                       @change=${e => this._updateSetting('autoGainControl', e.target.checked)}>
                                Auto Gain Control
                            </label>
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
                    </div>
                ` : nothing}

                <div class="transcript-area">
                    ${this.transcript.map(entry => html`
                        <div class="transcript-entry">
                            <span class="timestamp">[${entry.timestamp}]</span>
                            <span class="text">${entry.text}</span>
                        </div>
                    `)}
                    ${this._currentInterim ? html`
                        <div class="transcript-entry current-partial">
                            <span class="timestamp">[${this._formatTime(this.duration)}]</span>
                            <span class="text">${this._currentInterim}...</span>
                        </div>
                    ` : nothing}
                    ${this.transcript.length === 0 && !this._currentInterim ? html`
                        <div style="color: #555; text-align: center; margin-top: 80px;">
                            ${this.recording ? 'Listening for speech...' : 'Transcript will appear here.'}
                        </div>
                    ` : nothing}
                </div>

                ${this._folderHandle ? html`
                    <div class="recordings-section">
                        <div class="recordings-header">Previous Recordings</div>
                        <div class="recordings-list">
                            ${this._recordings.map(rec => html`
                                <div class="recording-item ${this._selectedRecording === rec ? 'active' : ''}" @click=${() => this._playRecording(rec)}>
                                    <span>📄 ${rec.name}</span>
                                    <span>▶</span>
                                </div>
                            `)}
                            ${this._recordings.length === 0 ? html`<div style="color: #555; padding: 8px;">No recordings found in folder.</div>` : nothing}
                        </div>
                        
                        ${this._playbackUrl ? html`
                            <div class="playback-controls">
                                <div style="font-size: 0.8em; color: #aaa;">Playing: ${this._selectedRecording.name}</div>
                                <audio controls src="${this._playbackUrl}" autoplay></audio>
                            </div>
                        ` : nothing}
                    </div>
                ` : nothing}
            </div>
        `;
    }
}

customElements.get('tc-audio-pipe') || customElements.define('tc-audio-pipe', AudioPipe);
