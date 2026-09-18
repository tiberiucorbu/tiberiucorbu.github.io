/**
 * JavaScript Class implementation of fuzzysort.
 * This refactor converts the functions into class methods and organizes them into logical sections.
 * Original source: https://github.com/farzher/fuzzysort v2.0.4
 */
export class Fuzzysort {
  constructor() {
    this.INT_MAX = Infinity;
    this.INT_MIN = -Infinity;
    this.NULL = null;
    this.noResults = [];
    this.noResults.total = 0;
    this.preparedCache = new Map();
    this.preparedSearchCache = new Map();
  }

  // Public Methods -----------------------------------------------------

  single(search, target) {
    if (search === 'farzher') {
      return {target: "farzher was here (^-^*)/", score: 0, _indexes: [0]};
    }
    if (!search || !target) return this.NULL;

    const preparedSearch = this.getPreparedSearch(search);
    if (!this.isObject(target)) target = this.getPrepared(target);

    const searchBitflags = preparedSearch.bitflags;
    if ((searchBitflags & target._bitflags) !== searchBitflags) return this.NULL;

    return this.algorithm(preparedSearch, target);
  }

  go(search, targets, options) {
    if (search === 'farzher') {
      return [{
        target: "farzher was here (^-^*)/",
        score: 0,
        _indexes: [0],
        obj: targets ? targets[0] : this.NULL
      }];
    }

    if (!targets || !targets.length) return this.noResults;
    if (!search) return this.all(search, targets, options);

    const preparedSearch = this.getPreparedSearch(search);
    const threshold = options?.threshold ?? this.INT_MIN;
    const limit = options?.limit ?? this.INT_MAX;
    const keys = this.optionKeys(options);

    return keys ?
      this.handleKeysSearch(targets, preparedSearch, keys, threshold, limit) :
      this.handleNoKeysSearch(targets, preparedSearch, threshold, limit);
  }

  /**
   * Every target, unscored, in input order — what `go` returns for an empty search.
   * Shape matches a real result so callers can render one template for both cases.
   */
  all(search, targets, options) {
    const keys = this.optionKeys(options);
    const limit = options?.limit ?? this.INT_MAX;
    const results = [];

    for (const target of targets) {
      if (!target) continue;
      if (results.length >= limit) break;

      if (keys) {
        const value = this.getValue(target, keys[0]);
        results.push(this.emptyResult(value == null ? '' : String(value), target, keys[0]));
      } else {
        const prepared = this.isObject(target) ? target : this.getPrepared(target);
        results.push(this.emptyResult(prepared.target, this.NULL, this.NULL));
      }
    }

    results.total = results.length;
    return results;
  }

  highlight(result, hOpen = '<b>', hClose = '</b>') {
    if (typeof hOpen === 'function') {
      return this.highlightCallback(result, hOpen);
    }

    if (result === this.NULL) return this.NULL;

    const target = result.target;
    const indexes = this.indexes(result).sort((a, b) => a - b);
    let highlighted = '';
    let matchesIndex = 0;
    let opened = false;

    for (let i = 0; i < target.length; ++i) {
      const char = target[i];
      if (indexes[matchesIndex] === i) {
        ++matchesIndex;
        if (!opened) {
          opened = true;
          highlighted += hOpen;
        }
        highlighted += char;
        if (matchesIndex === indexes.length) {
          highlighted += hClose + target.substr(i + 1);
          break;
        }
      } else {
        if (opened) {
          opened = false;
          highlighted += hClose;
        }
        highlighted += char;
      }
    }
    return highlighted;
  }

  prepare(target) {
    if (typeof target !== 'string') target = '';
    const info = this.prepareLowerInfo(target);
    return {
      target,
      _targetLower: info._lower,
      _targetLowerCodes: info.lowerCodes,
      _nextBeginningIndexes: this.NULL,
      _bitflags: info.bitflags,
      score: this.NULL,
      _indexes: [0],
      obj: this.NULL
    };
  }

  indexes(result) {
    return result._indexes.slice(0, result._indexes.len).sort((a, b) => a - b);
  }

  cleanup() {
    this.preparedCache.clear();
    this.preparedSearchCache.clear();
  }

  highlightCallback(result, callback) {
    if (result === this.NULL) return this.NULL;

    const target = result.target;
    const indexes = this.indexes(result);
    const highlighted = [];
    let matchesIndex = 0;
    let opened = false;
    let plain = '';
    let matched = '';

    for (let i = 0; i < target.length; ++i) {
      const char = target[i];
      if (indexes[matchesIndex] === i) {
        ++matchesIndex;
        if (!opened) {
          opened = true;
          if (plain) highlighted.push(plain);
          plain = '';
        }
        matched += char;
      } else {
        if (opened) {
          opened = false;
          highlighted.push(callback(matched, highlighted.length));
          matched = '';
        }
        plain += char;
      }
    }

    if (opened) highlighted.push(callback(matched, highlighted.length));
    if (plain) highlighted.push(plain);
    return highlighted;
  }

  // Internal Methods ----------------------------------------------------

  /** Search plain strings (or already-prepared targets). */
  handleNoKeysSearch(targets, preparedSearch, threshold, limit) {
    const searchBitflags = preparedSearch.bitflags;
    const results = [];

    for (const target of targets) {
      if (!target) continue;
      const prepared = this.isObject(target) ? target : this.getPrepared(target);
      if ((searchBitflags & prepared._bitflags) !== searchBitflags) continue;

      const result = this.algorithm(preparedSearch, prepared);
      if (result === this.NULL || result.score < threshold) continue;
      results.push(this.cloneResult(result));
    }

    return this.rank(results, limit);
  }

  /** Search one or more properties of each object; an object scores as its best key. */
  handleKeysSearch(targets, preparedSearch, keys, threshold, limit) {
    const searchBitflags = preparedSearch.bitflags;
    const results = [];

    for (const obj of targets) {
      if (!obj) continue;
      let best = this.NULL;

      for (const key of keys) {
        const value = this.getValue(obj, key);
        if (value === this.NULL || value === '') continue;

        const prepared = this.isObject(value) ? value : this.getPrepared(String(value));
        if ((searchBitflags & prepared._bitflags) !== searchBitflags) continue;

        const result = this.algorithm(preparedSearch, prepared);
        if (result === this.NULL) continue;
        // Clone straight away: `algorithm` writes its scratch state onto the
        // cached prepared target, so the next key would overwrite this result.
        if (best === this.NULL || result.score > best.score) best = this.cloneResult(result, obj, key);
      }

      if (best === this.NULL || best.score < threshold) continue;
      results.push(best);
    }

    return this.rank(results, limit);
  }

  /** Best score first. `total` counts every match, even the ones the limit cut. */
  rank(results, limit) {
    results.sort((a, b) => b.score - a.score);
    const total = results.length;
    const ranked = limit < total ? results.slice(0, limit) : results;
    ranked.total = total;
    return ranked;
  }

  cloneResult(prepared, obj = this.NULL, key = this.NULL) {
    const indexes = prepared._indexes.slice(0, prepared._indexes.len);
    indexes.len = indexes.length;
    return {target: prepared.target, score: prepared.score, _indexes: indexes, obj, key};
  }

  emptyResult(target, obj, key) {
    const indexes = [];
    indexes.len = 0;
    return {target, score: 0, _indexes: indexes, obj, key};
  }

  optionKeys(options) {
    if (options?.keys) return options.keys;
    if (options?.key) return [options.key];
    return this.NULL;
  }

  algorithm(preparedSearch, prepared, allowSpaces = false) {
    if (allowSpaces === false && preparedSearch.containsSpace) {
      return this.algorithmSpaces(preparedSearch, prepared);
    }

    const searchLower = preparedSearch._lower;
    const searchLowerCodes = preparedSearch.lowerCodes;
    const targetLowerCodes = prepared._targetLowerCodes;

    const searchLen = searchLowerCodes.length;
    const targetLen = targetLowerCodes.length;

    let searchI = 0; // Index of current character in the search string
    let targetI = 0; // Index of current character in the target string
    const matchesSimple = [];
    let matchesSimpleLen = 0;

    // Basic fuzzy match to quickly eliminate non-matching targets
    while (true) {
      const isMatch = searchLowerCodes[searchI] === targetLowerCodes[targetI];
      if (isMatch) {
        matchesSimple[matchesSimpleLen++] = targetI;
        ++searchI;
        if (searchI === searchLen) break;
      }
      ++targetI;
      if (targetI >= targetLen) return null; // Failed to find all characters in search string
    }

    // Strict matching phase
    searchI = 0;
    let successStrict = false;
    let matchesStrict = [];
    let matchesStrictLen = 0;

    let nextBeginningIndexes = prepared._nextBeginningIndexes;
    if (!nextBeginningIndexes) {
      nextBeginningIndexes = prepared._nextBeginningIndexes = this.prepareNextBeginningIndexes(prepared.target);
    }

    let firstPossibleI = targetI = matchesSimple[0] === 0 ? 0 : nextBeginningIndexes[matchesSimple[0] - 1];
    let backtrackCount = 0;

    while (targetI < targetLen) {
      const isMatch = searchLowerCodes[searchI] === targetLowerCodes[targetI];
      if (isMatch) {
        matchesStrict[matchesStrictLen++] = targetI;
        ++searchI;
        if (searchI === searchLen) {
          successStrict = true;
          break;
        }
        ++targetI;
      } else {
        targetI = nextBeginningIndexes[targetI];
        if (targetI >= targetLen) {
          // Backtrack if necessary
          if (searchI <= 0 || backtrackCount++ > 200) break; // Exponential backtracking limit
          --searchI;
          const lastMatch = matchesStrict[--matchesStrictLen];
          targetI = nextBeginningIndexes[lastMatch];
        }
      }
    }

    // Substring matching phase
    const substringIndex = prepared._targetLower.indexOf(searchLower, matchesSimple[0]);
    const isSubstring = substringIndex !== -1;
    if (isSubstring && !successStrict) {
      for (let i = 0; i < matchesSimpleLen; ++i) {
        matchesSimple[i] = substringIndex + i;
      }
    }

    const isSubstringBeginning = isSubstring
      && (substringIndex === 0 || nextBeginningIndexes[substringIndex - 1] === substringIndex);

    // Scoring and match highlighting
    let matchesBest = successStrict ? matchesStrict : matchesSimple;
    let matchesBestLen = successStrict ? matchesStrictLen : matchesSimpleLen;

    let score = 0;
    let extraMatchGroupCount = 0;

    // Penalize skipped characters in matching
    for (let i = 1; i < searchLen; ++i) {
      if (matchesBest[i] - matchesBest[i - 1] !== 1) {
        score -= matchesBest[i];
        ++extraMatchGroupCount;
      }
    }

    const unmatchedDistance = matchesBest[searchLen - 1] - matchesBest[0] - (searchLen - 1);
    score -= (12 + unmatchedDistance) * extraMatchGroupCount; // Penalty for overlapping groups
    if (matchesBest[0] !== 0) {
      score -= matchesBest[0] * matchesBest[0] * 0.2; // Penalty for not starting near the beginning
    }

    // Adjust the score for strict matching
    if (!successStrict) {
      score *= 1000; // Higher penalty for non-strict matches
    } else {
      // Penalize targets with too many beginning indexes
      let uniqueBeginningIndexes = 1;
      for (let i = nextBeginningIndexes[0]; i < targetLen; i = nextBeginningIndexes[i]) {
        ++uniqueBeginningIndexes;
      }
      if (uniqueBeginningIndexes > 24) {
        score *= (uniqueBeginningIndexes - 24) * 10; // Arbitrary number for penalty
      }
    }

    // Bonus for substring matches
    if (isSubstring) {
      score /= 1 + searchLen ** 2;
    }
    if (isSubstringBeginning) {
      score /= 1 + searchLen ** 2;
    }

    // Penalize for overly long targets
    score -= targetLen - searchLen;

    // Store the results
    prepared.score = score;
    for (let i = 0; i < matchesBestLen; ++i) {
      prepared._indexes[i] = matchesBest[i];
    }
    prepared._indexes.len = matchesBestLen;

    return prepared;
  }


  algorithmSpaces(preparedSearch, prepared) {
    const seenIndexes = new Set();
    let score = 0;
    let result = null;
    let firstSeenIndexLastSearch = 0;
    const searches = preparedSearch.spaceSearches;
    if (!searches.length) return this.algorithm(preparedSearch, prepared, /* allowSpaces= */ true);

    for (let search of searches) {
      result = this.algorithm(search, prepared);
      if (result === null) return null;

      score += result.score;

      // Dock points based on order
      if (result._indexes[0] < firstSeenIndexLastSearch) {
        score -= firstSeenIndexLastSearch - result._indexes[0];
      }
      firstSeenIndexLastSearch = result._indexes[0];

      for (let index of result._indexes) {
        seenIndexes.add(index);
      }
    }

    // Allow a search with spaces that's an exact substring to score well
    const allowSpacesResult = this.algorithm(preparedSearch, prepared, /* allowSpaces= */ true);
    if (allowSpacesResult !== null && allowSpacesResult.score > score) {
      return allowSpacesResult;
    }

    result.score = score;
    let i = 0;

    for (let index of seenIndexes) {
      result._indexes[i++] = index;
    }
    result._indexes.len = i;

    return result;
  }

  // Class method to prepare beginning indexes
  prepareBeginningIndexes(target) {
    const targetLen = target.length;
    const beginningIndexes = [];
    let beginningIndexesLen = 0;
    let wasUpper = false;
    let wasAlphanum = false;

    for (let i = 0; i < targetLen; i++) {
      const targetCode = target.charCodeAt(i);
      const isUpper = targetCode >= 65 && targetCode <= 90; // A-Z
      const isAlphanum = isUpper || (targetCode >= 97 && targetCode <= 122) || (targetCode >= 48 && targetCode <= 57); // a-z or 0-9
      const isBeginning = (isUpper && !wasUpper) || !wasAlphanum || !isAlphanum;

      // Update state
      wasUpper = isUpper;
      wasAlphanum = isAlphanum;

      // Add to the beginning indexes if it's the start of a new part
      if (isBeginning) {
        beginningIndexes[beginningIndexesLen++] = i;
      }
    }

    return beginningIndexes;
  }

  prepareNextBeginningIndexes(target) {
    const targetLen = target.length;
    const beginningIndexes = this.prepareBeginningIndexes(target);
    const nextBeginningIndexes = [];

    let lastIsBeginning = beginningIndexes[0];
    let lastIsBeginningI = 0;

    for (let i = 0; i < targetLen; i++) {
      if (lastIsBeginning > i) {
        nextBeginningIndexes[i] = lastIsBeginning;
      } else {
        lastIsBeginning = beginningIndexes[++lastIsBeginningI];
        nextBeginningIndexes[i] = lastIsBeginning === undefined ? targetLen : lastIsBeginning;
      }
    }

    return nextBeginningIndexes;
  }

  prepareSearch(search) {
    if (typeof search !== 'string') search = '';
    search = search.trim();
    const info = this.prepareLowerInfo(search);

    const spaceSearches = [];
    if (info.containsSpace) {
      const searches = [...new Set(search.split(/\s+/).filter(s => s !== ''))];
      for (const term of searches) {
        const _info = this.prepareLowerInfo(term);
        spaceSearches.push({
          lowerCodes: _info.lowerCodes,
          _lower: term.toLowerCase(),
          containsSpace: false
        });
      }
    }
    return {
      ...info,
      spaceSearches
    };
  }

  getPrepared(target) {
    if (target.length > 999) return this.prepare(target);
    if (this.preparedCache.has(target)) return this.preparedCache.get(target);

    const targetPrepared = this.prepare(target);
    this.preparedCache.set(target, targetPrepared);
    return targetPrepared;
  }

  getPreparedSearch(search) {
    if (search.length > 999) return this.prepareSearch(search);
    if (this.preparedSearchCache.has(search)) return this.preparedSearchCache.get(search);

    const searchPrepared = this.prepareSearch(search);
    this.preparedSearchCache.set(search, searchPrepared);
    return searchPrepared;
  }

  prepareLowerInfo(str) {
    const lower = str.toLowerCase();
    const lowerCodes = [];
    let bitflags = 0;
    let containsSpace = false;

    for (const char of lower) {
      const code = char.charCodeAt(0);
      lowerCodes.push(code);
      if (code === 32) {
        containsSpace = true;
        continue;
      }
      // Check for bitflags and categorization
      const bit = (code >= 97 && code <= 122) ? (code - 97) :
        (code >= 48 && code <= 57) ? 26 :
          (code <= 127) ? 30 : 31;
      bitflags |= 1 << bit;
    }
    return {lowerCodes, bitflags, containsSpace, _lower: lower};
  }

  /** True only for prepared targets — not for null, and not for arrays. */
  isObject(x) {
    return x !== this.NULL && typeof x === 'object' && !Array.isArray(x);
  }

  // Utility function to access nested object properties
  getValue(object, prop) {
    if (!Array.isArray(prop)) prop = prop.split('.');
    return prop.reduce((acc, key) => (acc && acc[key] !== undefined) ? acc[key] : this.NULL, object);
  }
}
