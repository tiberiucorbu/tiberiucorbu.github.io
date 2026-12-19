// Kids Data Store with IndexedDB + localStorage synchronization
export const DB_NAME = 'tc-kids-planner-db';
export const DB_VERSION = 1;

export const DEFAULT_ROUTINE_CARDS = [
  // Morgen
  {
    id: 'm-wake',
    slot: 'morning',
    emoji: '🛏️',
    title: 'Aufstehen & Strecken',
    enTitle: 'Wake Up & Stretch',
    article: 'Das',
    enArticle: 'The',
    enabled: true,
    tasks: [
      { step: 1, emoji: '⏰', title: 'Wecker hören', enTitle: 'Hear alarm' },
      { step: 2, emoji: '🙆', title: 'Decke wegschlagen & strecken', enTitle: 'Stretch arms' },
      { step: 3, emoji: '🩴', title: 'Hausschuhe anziehen', enTitle: 'Put on slippers' }
    ]
  },
  {
    id: 'm-teeth',
    slot: 'morning',
    emoji: '🪥',
    title: 'Zähne putzen',
    enTitle: 'Brush Teeth',
    article: 'Das',
    enArticle: 'The',
    enabled: true,
    tasks: [
      { step: 1, emoji: '🪥', title: 'Zahnpasta auf die Bürste', enTitle: 'Toothpaste on brush' },
      { step: 2, emoji: '🦷', title: 'Zähne kreisend sauber putzen', enTitle: 'Brush teeth clean' },
      { step: 3, emoji: '🚰', title: 'Mund & Bürste ausspülen', enTitle: 'Rinse mouth with water' }
    ]
  },
  {
    id: 'm-dress',
    slot: 'morning',
    emoji: '👕',
    title: 'Anziehen',
    enTitle: 'Get Dressed',
    article: 'Das',
    enArticle: 'The',
    enabled: true,
    tasks: [
      { step: 1, emoji: '🧦', title: 'Unterwäsche & Socken anziehen', enTitle: 'Underwear & socks' },
      { step: 2, emoji: '👖', title: 'Hose anziehen & zuknöpfen', enTitle: 'Pants on' },
      { step: 3, emoji: '👕', title: 'T-Shirt oder Pullover überziehen', enTitle: 'T-shirt or sweater' }
    ]
  },
  {
    id: 'm-breakfast',
    slot: 'morning',
    emoji: '🥣',
    title: 'Frühstücken',
    enTitle: 'Eat Breakfast',
    article: 'Das',
    enArticle: 'The',
    enabled: true,
    tasks: [
      { step: 1, emoji: '🥣', title: 'Schüssel & Löffel holen', enTitle: 'Get bowl & spoon' },
      { step: 2, emoji: '🥛', title: 'Müsli & Milch eingießen', enTitle: 'Pour cereal & milk' },
      { step: 3, emoji: '🥄', title: 'Aufessen & Teller abräumen', enTitle: 'Eat and clear bowl' }
    ]
  },
  {
    id: 'm-school',
    slot: 'morning',
    emoji: '🎒',
    title: 'Kita & Schule fertig machen',
    enTitle: 'Ready for Kindergarten',
    article: 'Die',
    enArticle: 'The',
    enabled: true,
    tasks: [
      { step: 1, emoji: '👟', title: 'Schuhe anziehen', enTitle: 'Put on shoes' },
      { step: 2, emoji: '🧥', title: 'Jacke anziehen', enTitle: 'Put on jacket' },
      { step: 3, emoji: '🎒', title: 'Rucksack auf den Rücken', enTitle: 'Backpack on' }
    ]
  },

  // Vormittag
  {
    id: 'v-kita',
    slot: 'forenoon',
    emoji: '🏫',
    title: 'Kita & Spielen mit Freunden',
    enTitle: 'Kindergarten & Play Friends',
    article: 'Die',
    enArticle: 'The',
    enabled: true,
    tasks: [
      { step: 1, emoji: '👋', title: 'Erzieher & Freunde begrüßen', enTitle: 'Greet teachers & friends' },
      { step: 2, emoji: '🧩', title: 'Spielen, bauen & lernen', enTitle: 'Play, build & learn' },
      { step: 3, emoji: '🍎', title: 'Gemeinsames Vormittagsfrühstück', enTitle: 'Morning snack together' }
    ]
  },
  {
    id: 'v-outdoor',
    slot: 'forenoon',
    emoji: '🌳',
    title: 'Garten & Frischluft',
    enTitle: 'Garden & Fresh Air',
    article: 'Der',
    enArticle: 'The',
    enabled: true,
    tasks: [
      { step: 1, emoji: '🧥', title: 'Matschsachen & Jacke anziehen', enTitle: 'Put on outdoor gear' },
      { step: 2, emoji: '🛝', title: 'Klettern, schaukeln & toben', enTitle: 'Climb, swing & run' },
      { step: 3, emoji: '🧼', title: 'Hände waschen nach dem Garten', enTitle: 'Wash hands after garden' }
    ]
  },

  // Mittag
  {
    id: 'n-lunch',
    slot: 'midday',
    emoji: '🍲',
    title: 'Mittagessen',
    enTitle: 'Eat Lunch',
    article: 'Das',
    enArticle: 'The',
    enabled: true,
    tasks: [
      { step: 1, emoji: '🧼', title: 'Hände mit Seife waschen', enTitle: 'Wash hands with soap' },
      { step: 2, emoji: '🍲', title: 'Am Tisch essen', enTitle: 'Eat at table' },
      { step: 3, emoji: '🧻', title: 'Mund abwischen', enTitle: 'Wipe mouth' }
    ]
  },
  {
    id: 'n-rest',
    slot: 'midday',
    emoji: '🧸',
    title: 'Ruhepause & Ausruhen',
    enTitle: 'Quiet Rest Time',
    article: 'Die',
    enArticle: 'The',
    enabled: true,
    tasks: [
      { step: 1, emoji: '🛏️', title: 'Kissen gemütlich hinlegen', enTitle: 'Lay on pillow' },
      { step: 2, emoji: '📖', title: 'Bilderbuch anschauen', enTitle: 'Look at picture book' },
      { step: 3, emoji: '🧘', title: 'Kräfte für den Tag sammeln', enTitle: 'Rest calmly' }
    ]
  },

  // Nachmittag
  {
    id: 'a-play',
    slot: 'afternoon',
    emoji: '⚽',
    title: 'Draußen spielen',
    enTitle: 'Play Outside',
    article: 'Das',
    enArticle: 'The',
    enabled: true,
    tasks: [
      { step: 1, emoji: '⚽', title: 'Ball oder Spielzeug schnappen', enTitle: 'Grab toys or ball' },
      { step: 2, emoji: '🏃', title: 'Rennen, klettern & toben', enTitle: 'Run and climb' },
      { step: 3, emoji: '🧽', title: 'Draußen-Sachen aufräumen', enTitle: 'Clean up outside toys' }
    ]
  },
  {
    id: 'a-craft',
    slot: 'afternoon',
    emoji: '🎨',
    title: 'Malen & Basteln',
    enTitle: 'Arts & Crafts',
    article: 'Das',
    enArticle: 'The',
    enabled: true,
    tasks: [
      { step: 1, emoji: '📄', title: 'Papier & Stifte holen', enTitle: 'Paper & crayons' },
      { step: 2, emoji: '🖍️', title: 'Buntes Kunstwerk malen', enTitle: 'Draw colorful picture' },
      { step: 3, emoji: '📦', title: 'Stifte wieder in die Box', enTitle: 'Put pens away' }
    ]
  },
  {
    id: 'a-snack',
    slot: 'afternoon',
    emoji: '🍎',
    title: 'Obst & Nachmittags-Snack',
    enTitle: 'Fruit Snack',
    article: 'Der',
    enArticle: 'The',
    enabled: true,
    tasks: [
      { step: 1, emoji: '🍎', title: 'Obst waschen & schneiden', enTitle: 'Wash fruit' },
      { step: 2, emoji: '😋', title: 'Leckere Häppchen essen', enTitle: 'Enjoy bites' },
      { step: 3, emoji: '🥛', title: 'Glas Wasser trinken', enTitle: 'Drink cup of water' }
    ]
  },
  {
    id: 'a-bike',
    slot: 'afternoon',
    emoji: '🚲',
    title: 'Laufrad & Fahrrad fahren',
    enTitle: 'Ride Bike / Scooter',
    article: 'Das',
    enArticle: 'The',
    enabled: true,
    tasks: [
      { step: 1, emoji: '🪖', title: 'Helm aufsetzen & festklicken', enTitle: 'Helmet on & click' },
      { step: 2, emoji: '🚲', title: 'Flotte Runden fahren', enTitle: 'Ride safely' },
      { step: 3, emoji: '🅿️', title: 'Fahrrad sicher parken', enTitle: 'Park bike safely' }
    ]
  },

  // Abend
  {
    id: 'e-tidy',
    slot: 'evening',
    emoji: '🧸',
    title: 'Spielzeug aufräumen',
    enTitle: 'Tidy Up Toys',
    article: 'Das',
    enArticle: 'The',
    enabled: true,
    tasks: [
      { step: 1, emoji: '🧩', title: 'Bausteine in die Kiste', enTitle: 'Blocks into box' },
      { step: 2, emoji: '📚', title: 'Bücher ins Regal stellen', enTitle: 'Books on shelf' },
      { step: 3, emoji: '🧹', title: 'Boden frei & sauber machen', enTitle: 'Clear the floor' }
    ]
  },
  {
    id: 'e-bath',
    slot: 'evening',
    emoji: '🛁',
    title: 'Baden & Duschen',
    enTitle: 'Bath & Shower',
    article: 'Das',
    enArticle: 'The',
    enabled: true,
    tasks: [
      { step: 1, emoji: '🩲', title: 'Ausziehen & ins warme Wasser', enTitle: 'Into warm water' },
      { step: 2, emoji: '🧼', title: 'Mit Schaum einseifen', enTitle: 'Wash with bubbles' },
      { step: 3, emoji: '🧖', title: 'Im Handtuch abtrocknen', enTitle: 'Dry off with towel' }
    ]
  },
  {
    id: 'e-teeth',
    slot: 'evening',
    emoji: '🪥',
    title: 'Abends Zähne putzen',
    enTitle: 'Evening Teeth Brushing',
    article: 'Das',
    enArticle: 'The',
    enabled: true,
    tasks: [
      { step: 1, emoji: '🪥', title: 'Zahnpasta auf die Bürste', enTitle: 'Toothpaste on brush' },
      { step: 2, emoji: '🦷', title: '2 Minuten sauber putzen', enTitle: 'Brush 2 minutes' },
      { step: 3, emoji: '🚰', title: 'Ausspülen & fertig!', enTitle: 'Rinse & done!' }
    ]
  },
  {
    id: 'e-story',
    slot: 'evening',
    emoji: '📖',
    title: 'Gute-Nacht-Geschichte',
    enTitle: 'Bedtime Story',
    article: 'Die',
    enArticle: 'The',
    enabled: true,
    tasks: [
      { step: 1, emoji: '📚', title: 'Lieblingsbuch aussuchen', enTitle: 'Pick favorite book' },
      { step: 2, emoji: '🛏️', title: 'In die Decke einkuscheln', enTitle: 'Snuggle in blanket' },
      { step: 3, emoji: '🎧', title: 'Der Geschichte lauschen', enTitle: 'Listen to story' }
    ]
  },
  {
    id: 'e-sleep',
    slot: 'evening',
    emoji: '😴',
    title: 'Schlafen gehen',
    enTitle: 'Sleep Tight',
    article: 'Das',
    enArticle: 'The',
    enabled: true,
    tasks: [
      { step: 1, emoji: '🧸', title: 'Kuscheltier in den Arm', enTitle: 'Hug stuffed animal' },
      { step: 2, emoji: '💡', title: 'Licht aus & Nachtlicht an', enTitle: 'Night light on' },
      { step: 3, emoji: '😴', title: 'Augen zu & süß träumen', enTitle: 'Close eyes & dream' }
    ]
  }
];

export const DEFAULT_PROFILE = {
  name: 'Mein Held',
  avatar: '🦁',
  pin: '1234',
  usePin: false,
  starRewardGoal: 10,
  rewardDescription: 'Großes Eisbecher-Essen mit Mama & Papa 🍦'
};

export const DEFAULT_WEEK_PLAN = [
  { dayIndex: 1, deDay: 'Montag', enDay: 'Monday', deShort: 'Mo', enShort: 'Mon', animal: '🦁', emoji: '🎨', deEvent: 'Malkurs & Basteln', enEvent: 'Painting & Crafts' },
  { dayIndex: 2, deDay: 'Dienstag', enDay: 'Tuesday', deShort: 'Di', enShort: 'Tue', animal: '🚀', emoji: '⚽', deEvent: 'Turnen & Sport', enEvent: 'Gymnastics & Sports' },
  { dayIndex: 3, deDay: 'Mittwoch', enDay: 'Wednesday', deShort: 'Mi', enShort: 'Wed', animal: '🐼', emoji: '🌳', deEvent: 'Waldtag & Natur', enEvent: 'Forest Nature Day' },
  { dayIndex: 4, deDay: 'Donnerstag', enDay: 'Thursday', deShort: 'Do', enShort: 'Thu', animal: '🦄', emoji: '🎵', deEvent: 'Musik & Rhythmus', enEvent: 'Music & Songs' },
  { dayIndex: 5, deDay: 'Freitag', enDay: 'Friday', deShort: 'Fr', enShort: 'Fri', animal: '🎈', emoji: '🍿', deEvent: 'Kuschel- & Filmabend', enEvent: 'Cozy Movie Night' },
  { dayIndex: 6, deDay: 'Samstag', enDay: 'Saturday', deShort: 'Sa', enShort: 'Sat', animal: '🏖️', emoji: '🏊', deEvent: 'Schwimmbad & Spielplatz', enEvent: 'Pool & Playground' },
  { dayIndex: 0, deDay: 'Sonntag', enDay: 'Sunday', deShort: 'So', enShort: 'Sun', animal: '🍦', emoji: '👵', deEvent: 'Oma & Opa besuchen', enEvent: 'Visit Grandparents' }
];

class KidsDataStore {
  constructor() {
    this._db = null;
    this._initPromise = null;
    this.storagePrefix = 'tc-kids-';
  }

  async init() {
    if (this._initPromise) return this._initPromise;
    this._initPromise = new Promise((resolve) => {
      try {
        if (!window.indexedDB) {
          resolve(false);
          return;
        }
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings');
          if (!db.objectStoreNames.contains('routine')) db.createObjectStore('routine');
          if (!db.objectStoreNames.contains('activity_log')) {
            db.createObjectStore('activity_log', { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains('pending_awards')) {
            db.createObjectStore('pending_awards', { keyPath: 'id' });
          }
        };
        req.onsuccess = (e) => {
          this._db = e.target.result;
          resolve(true);
        };
        req.onerror = () => resolve(false);
      } catch (err) {
        resolve(false);
      }
    });
    return this._initPromise;
  }

  _dispatch(name, detail) {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent(name, { detail }));
    }
  }

  // --- Profile / Setup ---
  getProfile() {
    try {
      const raw = localStorage.getItem(this.storagePrefix + 'profile');
      if (raw) return { ...DEFAULT_PROFILE, ...JSON.parse(raw) };
    } catch (e) {}
    return { ...DEFAULT_PROFILE };
  }

  saveProfile(profile) {
    const updated = { ...DEFAULT_PROFILE, ...profile };
    try {
      localStorage.setItem(this.storagePrefix + 'profile', JSON.stringify(updated));
    } catch (e) {}
    this._saveToIDB('settings', 'profile', updated);
    this._dispatch('tc-kids-profile-updated', updated);
    return updated;
  }

  // --- Routine Cards ---
  getRoutineCards() {
    try {
      const raw = localStorage.getItem(this.storagePrefix + 'routine-cards');
      if (raw) {
        const list = JSON.parse(raw);
        if (Array.isArray(list) && list.length > 0) {
          const hasForenoon = list.some(c => c && c.slot === 'forenoon');
          if (!hasForenoon) {
            const forenoonDefaults = DEFAULT_ROUTINE_CARDS.filter(c => c.slot === 'forenoon');
            const middayIndex = list.findIndex(c => c && c.slot === 'midday');
            if (middayIndex !== -1) {
              list.splice(middayIndex, 0, ...forenoonDefaults);
            } else {
              list.push(...forenoonDefaults);
            }
            this.saveRoutineCards(list);
          }
          return list;
        }
      }
    } catch (e) {}
    // Save defaults
    this.saveRoutineCards(DEFAULT_ROUTINE_CARDS);
    return [...DEFAULT_ROUTINE_CARDS];
  }

  saveRoutineCards(cards) {
    try {
      localStorage.setItem(this.storagePrefix + 'routine-cards', JSON.stringify(cards));
    } catch (e) {}
    this._saveToIDB('settings', 'routine-cards', cards);
    this._dispatch('tc-kids-routine-updated', cards);
  }

  // --- Daily Activity Completion ---
  getCompletedToday() {
    const todayStr = new Date().toDateString();
    try {
      const raw = localStorage.getItem(this.storagePrefix + 'completed-today');
      if (raw) {
        const data = JSON.parse(raw);
        if (data.date === todayStr && Array.isArray(data.ids)) {
          return data.ids;
        }
      }
    } catch (e) {}
    return [];
  }

  toggleCompleted(cardId) {
    const todayStr = new Date().toDateString();
    let current = this.getCompletedToday();
    const isNowCompleted = !current.includes(cardId);

    if (isNowCompleted) {
      current.push(cardId);
      this.logActivityEvent('check_done', cardId);
    } else {
      current = current.filter(id => id !== cardId);
    }

    try {
      localStorage.setItem(this.storagePrefix + 'completed-today', JSON.stringify({
        date: todayStr,
        ids: current
      }));
    } catch (e) {}

    this._dispatch('tc-kids-completed-changed', { ids: current, cardId, isNowCompleted });
    return { completed: current, isNowCompleted };
  }

  resetToday() {
    const todayStr = new Date().toDateString();
    try {
      localStorage.setItem(this.storagePrefix + 'completed-today', JSON.stringify({
        date: todayStr,
        ids: []
      }));
    } catch (e) {}
    this._dispatch('tc-kids-completed-changed', { ids: [] });
  }

  resetAll() {
    try {
      localStorage.removeItem(this.storagePrefix + 'profile');
      localStorage.removeItem(this.storagePrefix + 'routine-cards');
      localStorage.removeItem(this.storagePrefix + 'completed-today');
      localStorage.removeItem(this.storagePrefix + 'week-plan');
      localStorage.removeItem(this.storagePrefix + 'pending-awards');
      localStorage.removeItem(this.storagePrefix + 'activity-log');
    } catch (e) {}
    this._dispatch('tc-kids-profile-updated', DEFAULT_PROFILE);
    this._dispatch('tc-kids-routine-updated', DEFAULT_ROUTINE_CARDS);
    this._dispatch('tc-kids-completed-changed', { ids: [] });
  }

  // --- Historical Activity Log ---
  logActivityEvent(type, cardId, meta = {}) {
    const cards = this.getRoutineCards();
    const card = cards.find(c => c.id === cardId);
    const entry = {
      id: 'log-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
      timestamp: Date.now(),
      dateStr: new Date().toLocaleDateString(),
      timeStr: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      type,
      cardId,
      title: card ? card.title : (meta.title || 'Aktivität'),
      emoji: card ? card.emoji : (meta.emoji || '⭐'),
      slot: card ? card.slot : 'day',
      starsEarned: meta.stars || 1
    };

    let log = this.getActivityLog();
    log.unshift(entry);
    if (log.length > 250) log = log.slice(0, 250); // keep recent 250 events

    try {
      localStorage.setItem(this.storagePrefix + 'activity-log', JSON.stringify(log));
    } catch (e) {}
    this._saveToIDB('activity_log', entry.id, entry);
    return entry;
  }

  getActivityLog() {
    try {
      const raw = localStorage.getItem(this.storagePrefix + 'activity-log');
      if (raw) {
        const list = JSON.parse(raw);
        if (Array.isArray(list)) return list;
      }
    } catch (e) {}
    return [];
  }

  // --- Pending Achievements waiting for Parent Approval ---
  getPendingAwards() {
    try {
      const raw = localStorage.getItem(this.storagePrefix + 'pending-awards');
      if (raw) {
        const list = JSON.parse(raw);
        if (Array.isArray(list)) return list;
      }
    } catch (e) {}
    return [];
  }

  addPendingAward(award) {
    const pending = this.getPendingAwards();
    // Don't add duplicate pending award for the same badge if already pending
    if (pending.some(p => p.badgeId === award.badgeId && !p.reviewed)) {
      return false;
    }

    const item = {
      id: 'award-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
      badgeId: award.badgeId,
      name: award.name,
      emoji: award.emoji,
      desc: award.desc,
      earnedAt: Date.now(),
      dateStr: new Date().toLocaleDateString(),
      timeStr: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      source: award.source || 'routine',
      reviewed: false
    };

    pending.unshift(item);
    try {
      localStorage.setItem(this.storagePrefix + 'pending-awards', JSON.stringify(pending));
    } catch (e) {}
    this._saveToIDB('pending_awards', item.id, item);

    this._dispatch('tc-kids-pending-award', item);
    return true;
  }

  dismissPendingAward(awardId) {
    let pending = this.getPendingAwards();
    pending = pending.filter(p => p.id !== awardId && p.badgeId !== awardId);
    try {
      localStorage.setItem(this.storagePrefix + 'pending-awards', JSON.stringify(pending));
    } catch (e) {}
  }

  // --- Week Plan ---
  getWeekPlan() {
    try {
      const raw = localStorage.getItem(this.storagePrefix + 'week-plan');
      if (raw) {
        const list = JSON.parse(raw);
        if (Array.isArray(list) && list.length === 7) return list;
      }
    } catch (e) {}
    this.saveWeekPlan(DEFAULT_WEEK_PLAN);
    return [...DEFAULT_WEEK_PLAN];
  }

  saveWeekPlan(plan) {
    try {
      localStorage.setItem(this.storagePrefix + 'week-plan', JSON.stringify(plan));
    } catch (e) {}
    this._saveToIDB('settings', 'week-plan', plan);
  }

  // --- Export & Import ---
  exportFullData() {
    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      profile: this.getProfile(),
      routineCards: this.getRoutineCards(),
      weekPlan: this.getWeekPlan()
    };
  }

  importFullData(jsonOrObject) {
    let data = jsonOrObject;
    if (typeof data === 'string') {
      try {
        data = JSON.parse(data);
      } catch (err) {
        throw new Error('Ungültiges JSON-Format: ' + err.message);
      }
    }

    if (!data || typeof data !== 'object') {
      throw new Error('Import-Daten müssen ein JSON-Objekt oder ein Karten-Array sein.');
    }

    let cardsToImport = null;
    let profileToImport = null;
    let weekPlanToImport = null;

    if (Array.isArray(data)) {
      cardsToImport = data;
    } else {
      if (Array.isArray(data.routineCards)) {
        cardsToImport = data.routineCards;
      }
      if (data.profile && typeof data.profile === 'object') {
        profileToImport = data.profile;
      }
      if (Array.isArray(data.weekPlan)) {
        weekPlanToImport = data.weekPlan;
      }
    }

    if (!cardsToImport && !profileToImport && !weekPlanToImport) {
      throw new Error('Keine Routine-Karten oder Einstellungen im importierten JSON gefunden.');
    }

    let cardCount = 0;
    if (cardsToImport) {
      const validSlots = ['morning', 'forenoon', 'midday', 'afternoon', 'evening'];
      const normalized = cardsToImport.map((card, idx) => {
        if (!card || typeof card !== 'object') return null;
        const slot = validSlots.includes(card.slot) ? card.slot : 'morning';
        const tasks = Array.isArray(card.tasks) ? card.tasks.map((t, tIdx) => ({
          step: Number(t.step) || (tIdx + 1),
          emoji: String(t.emoji || '👉'),
          title: String(t.title || `Schritt ${tIdx + 1}`),
          enTitle: String(t.enTitle || t.title || `Step ${tIdx + 1}`)
        })) : [];

        return {
          id: String(card.id || `custom-${Date.now()}-${idx}`),
          slot,
          emoji: String(card.emoji || '⭐'),
          title: String(card.title || 'Aktivität'),
          enTitle: String(card.enTitle || card.title || 'Activity'),
          article: String(card.article || 'Das'),
          enArticle: String(card.enArticle || 'The'),
          enabled: card.enabled !== false,
          tasks
        };
      }).filter(Boolean);

      if (normalized.length === 0) {
        throw new Error('Keine gültigen Routine-Karten in den Importdaten enthalten.');
      }

      this.saveRoutineCards(normalized);
      cardCount = normalized.length;
    }

    if (profileToImport) {
      this.saveProfile(profileToImport);
    }

    if (weekPlanToImport && Array.isArray(weekPlanToImport)) {
      this.saveWeekPlan(weekPlanToImport);
      this._dispatch('tc-kids-routine-updated');
    }

    return {
      success: true,
      cardCount,
      hasProfile: !!profileToImport,
      hasWeekPlan: !!weekPlanToImport
    };
  }

  // --- Internal IDB Helpers ---
  async _saveToIDB(storeName, key, value) {
    if (!this._db) await this.init();
    if (!this._db) return;
    try {
      const tx = this._db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      if (store.keyPath) {
        store.put(value);
      } else {
        store.put(value, key);
      }
    } catch (e) {}
  }
}

export const kidsStore = new KidsDataStore();
