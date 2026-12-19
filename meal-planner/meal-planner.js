import {css, html, LitElement} from 'lit';
import {embed, loadEmbeddingDatasetFromHandles, findClosest, generate, generateSingleThread, onModelStatus} from '/components/embedding-search/embedding-search.js';
import '/website-commons/js/button.js';


const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const SLOTS = ['Breakfast', 'Lunch', 'Dinner'];

function getISOWeekNumber(date) {
    const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    return Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
}

function weekFileName(weekNumber) {
    return `kw${String(weekNumber).padStart(2, '0')}_meal_plan.md`;
}

function generateMarkdown(plan, weekNumber) {
    let md = `# Meal Plan - Week ${weekNumber}\n\n`;
    for (const day of DAYS) {
        const daySlots = SLOTS.map(slot => ({slot, recipe: plan[`${day}-${slot}`]}))
            .filter(s => s.recipe);
        if (daySlots.length === 0) continue;
        md += `## ${day}\n\n`;
        for (const {slot, recipe} of daySlots) {
            md += `### ${slot}\n`;
            md += `**${recipe.title}**`;
            if (recipe.serves) md += ` (serves ${recipe.serves})`;
            if (recipe.cooking_time_minutes) md += ` - ${recipe.cooking_time_minutes} min`;
            md += '\n\n';
            if (recipe.ingredients?.length) {
                md += `Ingredients:\n`;
                for (const ing of recipe.ingredients) {
                    md += `- ${ing}\n`;
                }
                md += '\n';
            }
        }
    }
    return md;
}

function parseMarkdown(md) {
    const plan = {};
    let currentDay = null;
    let currentSlot = null;
    let currentRecipe = null;
    for (const line of md.split('\n')) {
        const dayMatch = line.match(/^## (\w+)/);
        if (dayMatch && DAYS.includes(dayMatch[1])) {
            currentDay = dayMatch[1];
            continue;
        }
        const slotMatch = line.match(/^### (\w+)/);
        if (slotMatch && SLOTS.includes(slotMatch[1])) {
            currentSlot = slotMatch[1];
            currentRecipe = {title: '', ingredients: []};
            plan[`${currentDay}-${currentSlot}`] = currentRecipe;
            continue;
        }
        if (currentRecipe) {
            const titleMatch = line.match(/^\*\*(.+?)\*\*/);
            if (titleMatch) {
                currentRecipe.title = titleMatch[1];
                const servesMatch = line.match(/serves (\d+)/);
                if (servesMatch) currentRecipe.serves = parseInt(servesMatch[1]);
                const timeMatch = line.match(/(\d+) min/);
                if (timeMatch) currentRecipe.cooking_time_minutes = parseInt(timeMatch[1]);
                continue;
            }
            const ingMatch = line.match(/^- (.+)/);
            if (ingMatch) currentRecipe.ingredients.push(ingMatch[1]);
        }
    }
    return plan;
}

/** Helper: write string or ArrayBuffer to a FileSystemDirectoryHandle */
async function writeToHandle(dirHandle, fileName, data) {
    const fh = await dirHandle.getFileHandle(fileName, {create: true});
    const w = await fh.createWritable();
    await w.write(data);
    await w.close();
}

/** Helper: try to get a file handle, return null if not found */
async function tryGetFileHandle(dirHandle, name) {
    try { return await dirHandle.getFileHandle(name); } catch { return null; }
}

/** Helper: try to get a directory handle, return null if not found */
async function tryGetDirHandle(dirHandle, name) {
    try { return await dirHandle.getDirectoryHandle(name); } catch { return null; }
}

export class MealPlanner extends LitElement {
    static get styles() {
        return css`
            :host {
                display: block;
                max-width: 960px;
                margin: 0 auto;
                font-family: system-ui, sans-serif;
            }

            /* --- Idle / Open Folder --- */
            .open-folder {
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                min-height: 300px;
                gap: 16px;
            }
            .open-folder p { color: #666; }

            /* --- Cookbook selector --- */
            .cookbook-selector {
                display: flex;
                align-items: center;
                gap: 8px;
                margin-bottom: 1em;
            }
            .cookbook-selector select {
                padding: 6px 10px;
                font-size: 0.95em;
                border: 1px solid #ccc;
                border-radius: 4px;
            }

            /* --- Generation progress --- */
            .generation {
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 12px;
                padding: 2em 0;
            }
            .generation progress {
                width: 80%;
                max-width: 400px;
                height: 20px;
            }
            .generation .hint {
                font-size: 0.8em;
                color: #888;
            }

            /* --- Search --- */
            .search-section { margin-bottom: 1em; }
            .search-bar {
                display: flex;
                gap: 8px;
                align-items: center;
            }
            .search-bar input {
                flex: 1;
                padding: 8px 12px;
                font-size: 1em;
                border: 1px solid #ccc;
                border-radius: 4px;
            }
            .status {
                font-size: 0.85em;
                color: gray;
                min-height: 1.2em;
                margin-top: 4px;
            }
            .results {
                max-height: 500px;
                overflow-y: auto;
                border: 1px solid #e0e0e0;
                border-radius: 4px;
                margin-top: 4px;
            }
            .results:empty { display: none; }
            .result-item {
                padding: 8px 12px;
                cursor: pointer;
                border-bottom: 1px solid #f0f0f0;
            }
            .result-item:hover { background: #f0f8ff; }
            .result-title { font-weight: 500; }
            .result-meta { font-size: 0.8em; color: #666; }
            .result-item.selected {
                background: #e0f0ff;
                border-left: 3px solid #007BFF;
            }

            /* --- Expanded details --- */
            .result-details {
                padding: 8px 12px 12px;
                background: #fafafa;
                border-bottom: 1px solid #e0e0e0;
                font-size: 0.85em;
            }
            .result-details .detail-row { margin-bottom: 6px; }
            .result-details .detail-label { font-weight: 600; color: #333; margin-bottom: 2px; }
            .result-details .chef { color: #555; font-style: italic; }
            .result-details .description { color: #444; margin-bottom: 8px; }
            .result-details ul { margin: 2px 0 0; padding-left: 1.2em; }
            .result-details li { margin: 1px 0; }
            .result-details ol { margin: 2px 0 0; padding-left: 1.4em; }
            .result-details ol li { margin: 3px 0; }
            .result-details a { color: #007BFF; text-decoration: none; }
            .result-details a:hover { text-decoration: underline; }
            .pick-hint {
                font-size: 0.8em;
                color: #007BFF;
                margin-top: 4px;
                font-style: italic;
            }

            /* --- Grid cells --- */
            .grid-cell.drop-target {
                outline: 2px dashed #007BFF;
                outline-offset: -2px;
                cursor: pointer;
            }
            .grid-cell.drop-target:hover { background: #e0f0ff; }

            /* --- Week grid --- */
            .week-grid {
                display: grid;
                grid-template-columns: auto repeat(3, 1fr);
                gap: 1px;
                background: #e0e0e0;
                border: 1px solid #e0e0e0;
                border-radius: 4px;
                overflow: hidden;
                margin-top: 1em;
            }
            .grid-header {
                background: #007BFF;
                color: white;
                padding: 8px;
                font-weight: 600;
                text-align: center;
                font-size: 0.9em;
            }
            .grid-day {
                background: #f4f4f4;
                padding: 8px;
                font-weight: 600;
                display: flex;
                align-items: center;
                font-size: 0.9em;
            }
            .grid-cell {
                background: white;
                padding: 6px 8px;
                min-height: 48px;
                font-size: 0.85em;
                position: relative;
            }
            .grid-cell .recipe-name { font-weight: 500; }
            .grid-cell .recipe-info { font-size: 0.8em; color: #666; }
            .remove-btn {
                position: absolute;
                top: 2px;
                right: 4px;
                --tc-button-height: 20px;
                width: 20px;
                height: 20px;
                padding: 0;
            }
            /* --- Actions / status bar --- */
            .actions {
                margin-top: 1em;
                display: flex;
                gap: 8px;
                flex-wrap: wrap;
                align-items: center;
            }
            .save-status { font-size: 0.8em; color: #888; margin-left: auto; }

            .week-selector {
                display: flex;
                align-items: center;
                gap: 8px;
                margin-bottom: 1em;
            }
            .week-selector span { font-weight: 600; }
        `;
    }

    static properties = {
        status: {state: true},
        searchResults: {state: true},
        plan: {state: true},
        weekNumber: {state: true},
        _selectedRecipe: {state: true},
        _expandedRecipe: {state: true},
        _appState: {state: true},
        _cookbooks: {state: true},
        _selectedCookbook: {state: true},
        _genProgress: {state: true},
        _saveStatus: {state: true},
    };

    constructor() {
        super();
        this.status = '';
        this.searchResults = [];
        this.plan = {};
        this.weekNumber = getISOWeekNumber(new Date());
        this._selectedRecipe = null;
        this._expandedRecipe = null;
        this._expandedDetail = null;
        this._dataset = null;
        this._details = null;
        this._dirHandle = null;
        this._cookbooksDirHandle = null;
        this._activeCookbookHandle = null;
        this._appState = 'idle';
        this._cookbooks = [];
        this._selectedCookbook = null;
        this._genProgress = null;
        this._saveStatus = '';
        this._saveTimeout = null;
    }

    // ───────── Folder & Cookbook scanning ─────────

    async _openFolder() {
        try {
            this._dirHandle = await window.showDirectoryPicker({mode: 'readwrite'});
        } catch { return; }

        this._appState = 'scanning';
        this.status = 'Scanning cookbooks...';

        let cookbooksDirHandle = await tryGetDirHandle(this._dirHandle, 'cookbooks');
        if (!cookbooksDirHandle) {
            // First run: create structure and seed a small original open starter cookbook
            cookbooksDirHandle = await this._dirHandle.getDirectoryHandle('cookbooks', {create: true});
            const starterDir = await cookbooksDirHandle.getDirectoryHandle('starter', {create: true});
            const starterRecipes = [
                {title: 'Garlic Olive Oil Pasta', description: 'Quick pantry pasta with garlic, olive oil, and herbs.', ingredients: ['200 g spaghetti', '3 tbsp olive oil', '3 cloves garlic', 'parsley', 'salt & pepper'], instructions: ['Boil pasta in salted water until al dente.', 'Gently warm sliced garlic in olive oil.', 'Toss pasta with oil, parsley, and a splash of pasta water.'], serves: 2, preparation_time_minutes: 5, cooking_time_minutes: 12},
                {title: 'Simple Vegetable Stir-Fry', description: 'Crisp seasonal vegetables sautéed with soy sauce and ginger.', ingredients: ['1 broccoli head', '2 carrots', '1 bell pepper', '2 tbsp soy sauce', '1 tsp grated ginger', '1 tbsp sesame oil'], instructions: ['Slice vegetables into bite-sized pieces.', 'Stir-fry over high heat in oil for 5–6 minutes.', 'Add ginger and soy sauce, toss for 1 minute, and serve with rice.'], serves: 2, preparation_time_minutes: 10, cooking_time_minutes: 8},
                {title: 'Oat Banana Pancakes', description: 'Three-ingredient breakfast pancakes.', ingredients: ['2 ripe bananas', '2 eggs', '100 g rolled oats', 'pinch of cinnamon'], instructions: ['Blend bananas, eggs, oats, and cinnamon until smooth.', 'Cook small ladles in a lightly oiled pan 2 minutes per side.'], serves: 2, preparation_time_minutes: 5, cooking_time_minutes: 10},
            ].map((r) => JSON.stringify(r)).join('\n') + '\n';
            await writeToHandle(starterDir, 'recipes.json', new Blob([starterRecipes], {type: 'application/x-ndjson'}));
        }
        this._cookbooksDirHandle = cookbooksDirHandle;

        // Scan for cookbooks
        const cookbooks = [];
        for await (const [name, handle] of cookbooksDirHandle.entries()) {
            if (handle.kind !== 'directory') continue;
            let sourceFile = null;
            let hasEmbeddings = false;
            for await (const [fname] of handle.entries()) {
                if (fname.endsWith('-recipes.json') || fname === 'recipes.json') sourceFile = fname;
                if (fname === 'recipe-embeddings.bin') hasEmbeddings = true;
            }
            if (sourceFile) {
                cookbooks.push({name, dirHandle: handle, sourceFile, hasEmbeddings});
            }
        }

        this._cookbooks = cookbooks;

        if (cookbooks.length === 0) {
            this.status = 'No cookbooks found. Add a *-recipes.json file inside cookbooks/<name>/';
            this._appState = 'idle';
            return;
        }

        if (cookbooks.length === 1) {
            await this._loadCookbook(cookbooks[0]);
        } else {
            this._appState = 'selecting-cookbook';
        }
    }

    async _selectCookbook(e) {
        const name = e.target.value;
        const cb = this._cookbooks.find(c => c.name === name);
        if (cb) await this._loadCookbook(cb);
    }

    async _loadCookbook(cookbook) {
        this._selectedCookbook = cookbook.name;
        this._activeCookbookHandle = cookbook.dirHandle;

        if (!cookbook.hasEmbeddings) {
            await this._generateCookbookEmbeddings(cookbook);
            return;
        }

        this.status = 'Loading embeddings...';
        const binHandle = await cookbook.dirHandle.getFileHandle('recipe-embeddings.bin');
        const labelsHandle = await cookbook.dirHandle.getFileHandle('recipe-labels.json');
        this._dataset = await loadEmbeddingDatasetFromHandles(binHandle, labelsHandle);

        // Load details eagerly (local file, fast)
        const detailsHandle = await tryGetFileHandle(cookbook.dirHandle, 'recipe-details.json');
        if (detailsHandle) {
            const file = await detailsHandle.getFile();
            this._details = JSON.parse(await file.text());
        }

        this._appState = 'ready';
        this.status = `${cookbook.name}: ${this._dataset.labels.length} recipes loaded`;
        await this._autoLoadPlan();
    }

    async _generateCookbookEmbeddings(cookbook) {
        this._appState = 'generating';
        this._genProgress = {done: 0, total: 0};
        this.status = 'Reading recipes...';

        const sourceHandle = await cookbook.dirHandle.getFileHandle(cookbook.sourceFile);
        const file = await sourceHandle.getFile();
        const ndjsonText = await file.text();

        onModelStatus((s) => { this.status = s; });

        const progressFn = (done, total) => {
            this._genProgress = {done, total};
            this.status = `Embedding ${done} / ${total} recipes...`;
        };

        let result;
        try {
            result = await generate(ndjsonText, progressFn);
        } catch (err) {
            this.status = `Workers failed (${err.message}), falling back to single-thread...`;
            result = await generateSingleThread(ndjsonText, progressFn);
        }

        this.status = 'Saving embeddings...';
        await writeToHandle(cookbook.dirHandle, 'recipe-embeddings.bin', result.bin);
        await writeToHandle(cookbook.dirHandle, 'recipe-labels.json', result.labelsJson);
        await writeToHandle(cookbook.dirHandle, 'recipe-details.json', result.detailsJson);

        cookbook.hasEmbeddings = true;
        await this._loadCookbook(cookbook);
    }

    // ───────── Search ─────────

    async _search(e) {
        const query = e.target.value.trim();
        if (!query) { this.searchResults = []; return; }
        this.status = 'Searching...';
        const vecs = await embed([query]);
        const results = findClosest(vecs[0], this._dataset, 15);
        this.searchResults = results.map(r => ({...r.label, _idx: r.idx}));
        this._expandedRecipe = null;
        this._expandedDetail = null;
        this.status = `Found ${results.length} results`;
    }

    async _toggleExpand(recipe) {
        if (this._expandedRecipe === recipe) {
            this._expandedRecipe = null;
            this._expandedDetail = null;
            return;
        }
        this._expandedRecipe = recipe;
        this._expandedDetail = this._details?.[recipe._idx] || null;
        this.requestUpdate();
    }

    _selectRecipe(recipe) {
        this._selectedRecipe = this._selectedRecipe === recipe ? null : recipe;
    }

    _placeRecipe(day, slot) {
        if (!this._selectedRecipe) return;
        this.plan = {...this.plan, [`${day}-${slot}`]: this._selectedRecipe};
        this._selectedRecipe = null;
        this.searchResults = [];
        const input = this.renderRoot.querySelector('#search-input');
        if (input) input.value = '';
        this._scheduleSave();
    }

    _removeFromPlan(key) {
        const newPlan = {...this.plan};
        delete newPlan[key];
        this.plan = newPlan;
        this._scheduleSave();
    }

    // ───────── Week navigation ─────────

    async _changeWeek(delta) {
        let w = this.weekNumber + delta;
        if (w < 1) w = 52;
        if (w > 52) w = 1;
        this.weekNumber = w;
        this.plan = {};
        await this._autoLoadPlan();
    }

    // ───────── Auto save / load ─────────

    _scheduleSave() {
        clearTimeout(this._saveTimeout);
        this._saveStatus = 'Unsaved';
        this._saveTimeout = setTimeout(() => this._autoSave(), 1500);
    }

    async _autoSave() {
        if (!this._dirHandle) return;
        const fileName = weekFileName(this.weekNumber);
        const md = generateMarkdown(this.plan, this.weekNumber);
        try {
            await writeToHandle(this._dirHandle, fileName, md);
            this._saveStatus = `Saved ${fileName}`;
        } catch (err) {
            this._saveStatus = `Save error: ${err.message}`;
        }
    }

    async _autoLoadPlan() {
        if (!this._dirHandle) return;
        const fileName = weekFileName(this.weekNumber);
        const fh = await tryGetFileHandle(this._dirHandle, fileName);
        if (fh) {
            const file = await fh.getFile();
            this.plan = parseMarkdown(await file.text());
            this._saveStatus = `Loaded ${fileName}`;
        } else {
            this.plan = {};
            this._saveStatus = '';
        }
    }

    _clearPlan() {
        this.plan = {};
        this._scheduleSave();
    }

    // ───────── Render ─────────

    render() {
        switch (this._appState) {
            case 'idle': return this._renderIdle();
            case 'scanning': return this._renderScanning();
            case 'selecting-cookbook': return this._renderCookbookSelector();
            case 'generating': return this._renderGenerating();
            case 'ready': return this._renderMain();
        }
    }

    _renderIdle() {
        return html`
            <div class="open-folder">
                <h2>Meal Planner</h2>
                <p>Select your Meals folder to get started</p>
                <tc-button variant="primary" @click=${this._openFolder}>Open Folder</tc-button>
                <div class="status">${this.status}</div>
            </div>
        `;
    }

    _renderScanning() {
        return html`
            <div class="open-folder">
                <h2>Meal Planner</h2>
                <div class="status">${this.status}</div>
            </div>
        `;
    }

    _renderCookbookSelector() {
        return html`
            <div class="open-folder">
                <h2>Select a Cookbook</h2>
                <select @change=${this._selectCookbook}>
                    <option value="">-- choose --</option>
                    ${this._cookbooks.map(c => html`
                        <option value="${c.name}">${c.name} ${c.hasEmbeddings ? '' : '(needs indexing)'}</option>
                    `)}
                </select>
                <div class="status">${this.status}</div>
            </div>
        `;
    }

    _renderGenerating() {
        const p = this._genProgress;
        return html`
            <div class="generation">
                <h2>Indexing ${this._selectedCookbook}</h2>
                <div>${this.status}</div>
                ${p ? html`
                    <progress value="${p.done}" max="${p.total}"></progress>
                    <div>${p.done} / ${p.total} recipes</div>
                ` : ''}
                <div class="hint">This takes a few minutes the first time. Results are saved for future use.</div>
            </div>
        `;
    }

    _renderMain() {
        return html`
            ${this._cookbooks.length > 1 ? html`
                <div class="cookbook-selector">
                    <label>Cookbook:</label>
                    <select @change=${this._selectCookbook}>
                        ${this._cookbooks.map(c => html`
                            <option value="${c.name}" ?selected=${c.name === this._selectedCookbook}>${c.name}</option>
                        `)}
                    </select>
                </div>
            ` : ''}

            <div class="week-selector">
                <tc-button variant="icon" @click=${() => this._changeWeek(-1)}>&lt;</tc-button>
                <span>Week ${this.weekNumber}</span>
                <tc-button variant="icon" @click=${() => this._changeWeek(1)}>&gt;</tc-button>
            </div>

            <div class="search-section">
                <div class="search-bar">
                    <input id="search-input"
                           placeholder="Search recipes... e.g. 'quick chicken pasta'"
                           @change=${this._search}>
                </div>
                <div class="status">${this.status}</div>

                <div class="results">
                    ${this.searchResults.map(recipe => html`
                        <div class="result-item ${this._selectedRecipe === recipe ? 'selected' : ''}"
                             @click=${() => this._toggleExpand(recipe)}>
                            <div>
                                <div class="result-title">${recipe.title}</div>
                                <div class="result-meta">
                                    ${recipe.serves ? `Serves ${recipe.serves}` : ''}
                                    ${recipe.cooking_time_minutes ? `- ${recipe.cooking_time_minutes} min` : ''}
                                    ${recipe.preparation_time_minutes ? `(${recipe.preparation_time_minutes} min prep)` : ''}
                                </div>
                            </div>
                        </div>
                        ${this._expandedRecipe === recipe && this._expandedDetail ? html`
                            <div class="result-details">
                                ${this._expandedDetail.chef ? html`<div class="chef">by ${this._expandedDetail.chef}</div>` : ''}
                                ${this._expandedDetail.description ? html`<div class="description">${this._expandedDetail.description}</div>` : ''}
                                ${this._expandedDetail.ingredients?.length ? html`
                                    <div class="detail-row">
                                        <div class="detail-label">Ingredients</div>
                                        <ul>${this._expandedDetail.ingredients.map(i => html`<li>${i}</li>`)}</ul>
                                    </div>
                                ` : ''}
                                ${this._expandedDetail.instructions?.length ? html`
                                    <div class="detail-row">
                                        <div class="detail-label">Instructions</div>
                                        <ol>${this._expandedDetail.instructions.map(s => html`<li>${s}</li>`)}</ol>
                                    </div>
                                ` : ''}
                                ${this._expandedDetail.url ? html`<div class="detail-row"><a href="${this._expandedDetail.url}" target="_blank" rel="noopener noreferrer" title="Opens external website (bbc.co.uk)">View original recipe ↗</a></div>` : ''}
                                <tc-button variant="primary" class="btn-select" @click=${(e) => { e.stopPropagation(); this._selectRecipe(recipe); }}>Select for plan</tc-button>
                            </div>
                        ` : ''}
                    `)}
                </div>
                ${this._selectedRecipe ? html`<div class="pick-hint">Click a cell in the grid below to place "${this._selectedRecipe.title}"</div>` : ''}
            </div>

            <div class="week-grid">
                <div class="grid-header"></div>
                ${SLOTS.map(slot => html`<div class="grid-header">${slot}</div>`)}

                ${DAYS.map(day => html`
                    <div class="grid-day">${day}</div>
                    ${SLOTS.map(slot => {
                        const key = `${day}-${slot}`;
                        const recipe = this.plan[key];
                        const isTarget = !!this._selectedRecipe;
                        return html`
                            <div class="grid-cell ${isTarget ? 'drop-target' : ''}"
                                 @click=${() => this._placeRecipe(day, slot)}>
                                ${recipe ? html`
                                    <div class="recipe-name">${recipe.title}</div>
                                    <div class="recipe-info">
                                        ${recipe.serves ? `${recipe.serves} srv` : ''}
                                        ${recipe.cooking_time_minutes ? `${recipe.cooking_time_minutes}m` : ''}
                                    </div>
                                    <tc-button variant="icon" class="remove-btn" @click=${e => { e.stopPropagation(); this._removeFromPlan(key); }}>&times;</tc-button>
                                ` : ''}
                            </div>
                        `;
                    })}
                `)}
            </div>

            <div class="actions">
                <tc-button variant="danger" class="btn-clear" @click=${this._clearPlan}>Clear</tc-button>
                <span class="save-status">${this._saveStatus}</span>
            </div>
        `;
    }
}

if (!customElements.get('tc-meal-planner')) {
    customElements.define('tc-meal-planner', MealPlanner);
}
