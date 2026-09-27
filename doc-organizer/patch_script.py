import os
import re

# Patch series-history.js
path_sh = '/home/tiber/Sync/projects/tibi.github.io/doc-organizer/series-history.js'
with open(path_sh, 'r') as f:
    sh = f.read()

sh = sh.replace("'category', 'subCategory', 'thirdLevel', 'title', 'what', 'who', 'toWhom',",
                "'category', 'subCategory', 'thirdLevel', 'fourthLevel', 'title', 'what', 'who', 'toWhom',")

sh = sh.replace("return [o.category, o.subCategory, o.thirdLevel, o.who, o.what].map(norm).join('|');",
                "return [o.category, o.subCategory, o.thirdLevel, o.fourthLevel, o.who, o.what].map(norm).join('|');")

sh = sh.replace("const path = [entry.category, entry.subCategory, entry.thirdLevel].filter(Boolean).join('/');",
                "const path = [entry.category, entry.subCategory, entry.thirdLevel, entry.fourthLevel].filter(Boolean).join('/');")

with open(path_sh, 'w') as f:
    f.write(sh)


# Patch doc-organizer.js
path_do = '/home/tiber/Sync/projects/tibi.github.io/doc-organizer/doc-organizer.js'
with open(path_do, 'r') as f:
    d = f.read()

# 1. Update MD_FIELDS
d = d.replace("['thirdlevel', 'thirdLevel'],\n    ['title', 'title']", "['thirdlevel', 'thirdLevel'], ['fourthlevel', 'fourthLevel'],\n    ['title', 'title']")

# 2. Add fourthLevel default
d = d.replace("this._lastUsedThirdLevel = '';", "this._lastUsedThirdLevel = '';\n        this._lastUsedFourthLevel = '';")

# Replace the two occurrences of thirdLevel initialization in _organize updates
d = d.replace("thirdLevel: existing?.thirdLevel || series.thirdLevel || (existing?.category || this._lastUsedCategory || this._categories[0] === this._lastUsedCategory ? this._lastUsedThirdLevel : ''),",
"""thirdLevel: existing?.thirdLevel || series.thirdLevel || (existing?.category || this._lastUsedCategory || this._categories[0] === this._lastUsedCategory ? this._lastUsedThirdLevel : ''),
            fourthLevel: existing?.fourthLevel || series.fourthLevel || (existing?.category || this._lastUsedCategory || this._categories[0] === this._lastUsedCategory ? this._lastUsedFourthLevel : ''),""")

d = d.replace("thirdLevel: p.thirdLevel || '',", "thirdLevel: p.thirdLevel || '',\n                            fourthLevel: p.fourthLevel || '',")


# 3. Path generation functions
d = d.replace("return [o.category, o.subCategory, o.thirdLevel].filter(Boolean).join('/');",
              "return [o.category, o.subCategory, o.thirdLevel, o.fourthLevel].filter(Boolean).join('/');")
d = d.replace("for (const part of [o.category, o.subCategory, o.thirdLevel].filter(Boolean)) {",
              "for (const part of [o.category, o.subCategory, o.thirdLevel, o.fourthLevel].filter(Boolean)) {")
d = d.replace("if (o.thirdLevel) finalDestPath += `${o.thirdLevel}/`;",
              "if (o.thirdLevel) finalDestPath += `${o.thirdLevel}/`;\n        if (o.fourthLevel) finalDestPath += `${o.fourthLevel}/`;")
d = d.replace("if (o.thirdLevel) {",
"""if (o.thirdLevel) {
            finalDir = await finalDir.getDirectoryHandle(o.thirdLevel, {create: true});
        }
        if (o.fourthLevel) {""")

d = d.replace("this._lastUsedThirdLevel = o.thirdLevel || '';", "this._lastUsedThirdLevel = o.thirdLevel || '';\n            this._lastUsedFourthLevel = o.fourthLevel || '';")
d = d.replace("return {category: e.category || '', subCategory: e.subCategory || '', thirdLevel: e.thirdLevel || '', extra};",
              "return {category: e.category || '', subCategory: e.subCategory || '', thirdLevel: e.thirdLevel || '', fourthLevel: e.fourthLevel || '', extra};")
d = d.replace("if (o?.thirdLevel) previewPath += `${o.thirdLevel}/`;",
              "if (o?.thirdLevel) previewPath += `${o.thirdLevel}/`;\n        if (o?.fourthLevel) previewPath += `${o.fourthLevel}/`;")


# 4. _prompt methods for subcategory and fourthLevel, and update _promptThirdLevel for signature consistency
prompt_methods = """
    _promptSubCategory(srcName, o) {
        const next = window.prompt('Subcategory name (leave empty for none):', o?.subCategory || '');
        if (next !== null) {
            this._updateOrganize(srcName, {subCategory: next.trim(), thirdLevel: '', fourthLevel: ''});
        }
    }

    _thirdLevelsFor(o) {
        const k = `${o?.category || ''}/${o?.subCategory || ''}`;
        return this._subSubCategories[k] || [];
    }

    _promptThirdLevel(srcName, o) {
        const next = window.prompt('3rd folder name (leave empty for none):', o?.thirdLevel || '');
        if (next !== null) {
            this._updateOrganize(srcName, {thirdLevel: next.trim(), fourthLevel: ''});
        }
    }
    
    _fourthLevelsFor(o) {
        // As a simple approach, we can just return an empty array if we don't have deeper scanning yet,
        // so it only shows the currently typed value or 'None'
        return [];
    }

    _promptFourthLevel(srcName, o) {
        const next = window.prompt('4th folder name (leave empty for none):', o?.fourthLevel || '');
        if (next !== null) {
            this._updateOrganize(srcName, {fourthLevel: next.trim()});
        }
    }
"""

# Replace the existing _thirdLevelsFor and _promptThirdLevel with the block above
d = re.sub(r'    _thirdLevelsFor\(o\) \{[\s\S]*?_promptThirdLevel\(srcName, o\) \{[\s\S]*?\}\n', prompt_methods, d, count=1)


# 5. UI Updates in folder-rows (subCategory edit button, and 4th folder condition)
# Update subCategory row to add pencil icon
sub_cat_search = """                        <select @change=${e => this._updateOrganize(src.name, {subCategory: e.target.value, thirdLevel: ''})}>
                            ${folderOptions(this._subCategories[o.category || ''], o.subCategory)}
                        </select>
                        ${this._renderPull(src.name, 'subCategory', series)}"""
sub_cat_replace = """                        <select @change=${e => this._updateOrganize(src.name, {subCategory: e.target.value, thirdLevel: '', fourthLevel: ''})}>
                            ${folderOptions(this._subCategories[o.category || ''], o.subCategory)}
                        </select>
                        <tc-button variant="icon" class="pull-btn" title="Type a new Subcategory"
                                   @click=${() => this._promptSubCategory(src.name, o)}>✎</tc-button>
                        ${this._renderPull(src.name, 'subCategory', series)}"""
d = d.replace(sub_cat_search, sub_cat_replace)

# Update thirdLevel row to also clear fourthLevel on change
third_cat_search = """                        <select @change=${e => this._updateOrganize(src.name, {thirdLevel: e.target.value})}>
                            ${folderOptions(this._thirdLevelsFor(o), o.thirdLevel)}
                        </select>
                        <tc-button variant="icon" class="pull-btn" title="Type a new 3rd folder name"
                                   @click=${() => this._promptThirdLevel(src.name, o)}>✎</tc-button>
                        ${this._renderPull(src.name, 'thirdLevel', series)}"""
third_cat_replace = """                        <select @change=${e => this._updateOrganize(src.name, {thirdLevel: e.target.value, fourthLevel: ''})}>
                            ${folderOptions(this._thirdLevelsFor(o), o.thirdLevel)}
                        </select>
                        <tc-button variant="icon" class="pull-btn" title="Type a new 3rd folder name"
                                   @click=${() => this._promptThirdLevel(src.name, o)}>✎</tc-button>
                        ${this._renderPull(src.name, 'thirdLevel', series)}"""
d = d.replace(third_cat_search, third_cat_replace)

# Add 4th folder directly under 3rd folder
third_row = """                    <label class="folder-row">
                        ${fieldLabel('🗂', '3rd Folder', true)}
""" + third_cat_replace + """
                    </label>"""
fourth_row = third_row + """
                    ${o.thirdLevel ? html`
                    <label class="folder-row">
                        ${fieldLabel('📁', '4th Folder', true)}
                        <select @change=${e => this._updateOrganize(src.name, {fourthLevel: e.target.value})}>
                            ${folderOptions(this._fourthLevelsFor(o), o.fourthLevel)}
                        </select>
                        <tc-button variant="icon" class="pull-btn" title="Type a new 4th folder name"
                                   @click=${() => this._promptFourthLevel(src.name, o)}>✎</tc-button>
                        ${this._renderPull(src.name, 'fourthLevel', series)}
                    </label>` : nothing}"""

d = d.replace(third_row, fourth_row)


# And in the split-view (around line 4970) for _updateOrganize calls:
d = d.replace("update({category: e.target.value, subCategory: '', thirdLevel: ''})", "update({category: e.target.value, subCategory: '', thirdLevel: '', fourthLevel: ''})")
d = d.replace("update({subCategory: e.target.value, thirdLevel: ''})", "update({subCategory: e.target.value, thirdLevel: '', fourthLevel: ''})")
d = d.replace("update({thirdLevel: e.target.value})", "update({thirdLevel: e.target.value, fourthLevel: ''})")

# 6. Fuzzy Search Input over past filings
# We will inject this before or inside _renderSeriesRow.
# Let's add a `_searchPastSeries(srcName, term)` state or similar.
# Since lit uses datalist effectively, we can add an input with list="past-series".

search_input_html = """
                <span class="series-title" title="Search past filings">🔍 Search past filings:</span>
                <input type="text" list="past-series-list" placeholder="Search by name, path..."
                       @change=${e => this._applySeriesByLabel(src.name, e.target.value)}
                       @input=${e => this._seriesSearchTerm = e.target.value}
                       .value=${this._seriesSearchTerm || ''} />
                <datalist id="past-series-list">
                    ${this._seriesHistory.map(e => html`<option value="${seriesLabel(e)}"></option>`)}
                </datalist>
                ${this._hasAppliedSeries(src.name) ? html`
                    <tc-button variant="secondary" title="Revert prefill" @click=${() => this._revertSeries(src.name)}>Revert</tc-button>
                ` : nothing}
"""

# Let's write the methods:
methods_str = """
    _applySeriesByLabel(srcName, label) {
        const entry = this._seriesHistory.find(e => seriesLabel(e) === label);
        if (entry) {
            // Save state for revert
            if (!this._preSeriesState) this._preSeriesState = {};
            this._preSeriesState[srcName] = {...this._organize[srcName]};
            this._applySeries(srcName, entry.key);
            this._seriesSearchTerm = '';
            this.requestUpdate();
        }
    }

    _hasAppliedSeries(srcName) {
        return this._preSeriesState && this._preSeriesState[srcName];
    }

    _revertSeries(srcName) {
        if (this._hasAppliedSeries(srcName)) {
            this._updateOrganize(srcName, this._preSeriesState[srcName]);
            delete this._preSeriesState[srcName];
            this.requestUpdate();
        }
    }
"""

d = re.sub(r'    _seriesSuggestion\(src, o\) \{', methods_str + r'\n    _seriesSuggestion(src, o) {', d)

# Add search_input_html into _renderSeriesRow
# Currently:
#             <div class="series-row" @click=${e => e.stopPropagation()}>
#                 <span class="series-title" title="Reuse the form of a document you already filed">🔁 Series</span>

old_series_html = """<div class="series-row" @click=${e => e.stopPropagation()}>
                <span class="series-title" title="Reuse the form of a document you already filed">🔁 Series</span>"""

new_series_html = """<div class="series-row" @click=${e => e.stopPropagation()}>
                <span class="series-title" title="Reuse the form of a document you already filed">🔁 Series</span>
""" + search_input_html

d = d.replace(old_series_html, new_series_html)

# Also update the original <select> _updateOrganize occurrences in folder-rows (missed the `category` one):
d = d.replace("{category: e.target.value, subCategory: '', thirdLevel: ''}", "{category: e.target.value, subCategory: '', thirdLevel: '', fourthLevel: ''}")


with open(path_do, 'w') as f:
    f.write(d)
