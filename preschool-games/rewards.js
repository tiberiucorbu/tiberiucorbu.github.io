// Kids Rewards & Sticker System
import {getAppLanguage} from '/components/voice-selector/voice-selector.js';

export const STORAGE_KEY_UNLOCKED = 'tc-kids-unlocked-stickers';
export const STORAGE_KEY_BOARD = 'tc-kids-board-stickers';
export const STORAGE_KEY_SCENE = 'tc-kids-board-scene';

export const STICKER_CATALOG = [
  // Game Awards (Unlocked by completing games & milestones)
  {
    id: 'balloon_hero',
    emoji: '🎈',
    category: 'awards',
    deName: 'Ballon-Held',
    enName: 'Balloon Hero',
    deDesc: 'Alle Ziel-Ballons gefangen!',
    enDesc: 'Popped all target balloons!',
    source: '/preschool-games/balloons'
  },
  {
    id: 'shape_sorter',
    emoji: '🔷',
    category: 'awards',
    deName: 'Formen-Meister',
    enName: 'Shape Master',
    deDesc: 'Formen & Farben richtig zugeordnet!',
    enDesc: 'Sorted shapes & colors correctly!',
    source: '/preschool-games/shapes'
  },
  {
    id: 'animal_safari',
    emoji: '🦁',
    category: 'awards',
    deName: 'Tier-Freund',
    enName: 'Animal Safari',
    deDesc: 'Tierstimmen & Tier-Memory gelöst!',
    enDesc: 'Discovered animals & sounds!',
    source: '/preschool-games/animals'
  },
  {
    id: 'word_master',
    emoji: '🔤',
    category: 'awards',
    deName: 'Wörter-Profi',
    enName: 'Word Explorer',
    deDesc: 'Erste Wörter entdeckt und gelernt!',
    enDesc: 'Explored and learned first words!',
    source: '/preschool-games/words'
  },
  {
    id: 'music_star',
    emoji: '🎵',
    category: 'awards',
    deName: 'Musik-Virtuose',
    enName: 'Music Star',
    deDesc: 'Wunderschöne Melodien am Xylophon gespielt!',
    enDesc: 'Played beautiful melodies on xylophone!',
    source: '/preschool-games/music'
  },
  {
    id: 'magic_artist',
    emoji: '🎨',
    category: 'awards',
    deName: 'Zauber-Künstler',
    enName: 'Magic Artist',
    deDesc: 'Farbenfrohe Finger-Kunstwerke gemalt!',
    enDesc: 'Painted colorful finger art!',
    source: '/preschool-games/paint'
  },
  {
    id: 'dccs_genius',
    emoji: '🔄',
    category: 'awards',
    deName: 'Regel-Fuchs',
    enName: 'Flexibility Champ',
    deDesc: 'Kognitive Flexibilität & Set-Shifting gemeistert!',
    enDesc: 'Mastered rule-shifting challenge!',
    source: '/vorschule/dccs'
  },
  {
    id: 'stroop_champ',
    emoji: '☀️🌙',
    category: 'awards',
    deName: 'Blitz-Checker',
    enName: 'Impulse Star',
    deDesc: 'Verkehrte Welt Impulskontrolle gewonnen!',
    enDesc: 'Won the Day & Night impulse game!',
    source: '/vorschule/stroop'
  },
  {
    id: 'sentence_hero',
    emoji: '🎧',
    category: 'awards',
    deName: 'Satz-Baumeister',
    enName: 'Sentence Hero',
    deDesc: 'Verbales Satzgedächtnis trainiert!',
    enDesc: 'Built guided sentence sequences!',
    source: '/vorschule/sentence'
  },
  {
    id: 'story_teller',
    emoji: '📖',
    category: 'awards',
    deName: 'Geschichten-Profi',
    enName: 'Storyteller',
    deDesc: 'Bildergeschichte in 3 Schritten gelöst!',
    enDesc: 'Sequenced picture story chronologically!',
    source: '/vorschule/story'
  },
  {
    id: 'rocket_timer',
    emoji: '🚀',
    category: 'awards',
    deName: 'Raketen-Pilot',
    enName: 'Rocket Pilot',
    deDesc: 'Raketen-Timer erfolgreich gestartet!',
    enDesc: 'Launched the visual rocket timer!',
    source: '/vorschule/timer'
  },
  {
    id: 'routine_master',
    emoji: '🌟',
    category: 'awards',
    deName: 'Alltags-Held',
    enName: 'Routine Hero',
    deDesc: 'Alle Tages-Aufgaben gemeistert!',
    enDesc: 'Completed all routine activities!',
    source: '/preschool-games/planner'
  },

  // Starter Fun Stickers (Available immediately)
  { id: 'unicorn', emoji: '🦄', category: 'starter', deName: 'Einhorn', enName: 'Unicorn', deDesc: 'Magisch & bunt', enDesc: 'Magical & colorful' },
  { id: 't_rex', emoji: '🦖', category: 'starter', deName: 'Dino T-Rex', enName: 'T-Rex Dino', deDesc: 'Urzeit-Gigant', enDesc: 'Gentle giant' },
  { id: 'rainbow', emoji: '🌈', category: 'starter', deName: 'Regenbogen', enName: 'Rainbow', deDesc: 'Schöne Farben', enDesc: 'Beautiful colors' },
  { id: 'rocket_ship', emoji: '🛸', category: 'starter', deName: 'UFO', enName: 'UFO Flying Saucer', deDesc: 'Aus dem All', enDesc: 'From outer space' },
  { id: 'kitten', emoji: '🐱', category: 'starter', deName: 'Kätzchen', enName: 'Kitten', deDesc: 'Miau miau!', enDesc: 'Meow meow!' },
  { id: 'puppy', emoji: '🐶', category: 'starter', deName: 'Welpe', enName: 'Puppy', deDesc: 'Wuff wuff!', enDesc: 'Woof woof!' },
  { id: 'crown', emoji: '👑', category: 'starter', deName: 'Goldkrone', enName: 'Golden Crown', deDesc: 'Für Prinzen & Prinzessinnen', enDesc: 'Royal crown' },
  { id: 'trophy', emoji: '🏆', category: 'starter', deName: 'Siegerpokal', enName: 'Trophy', deDesc: 'Du bist fantastisch!', enDesc: 'You are awesome!' },
  { id: 'star_gold', emoji: '⭐', category: 'starter', deName: 'Super-Stern', enName: 'Super Star', deDesc: 'Glänzt für dich', enDesc: 'Shining bright' },
  { id: 'ice_cream', emoji: '🍦', category: 'starter', deName: 'Eistüte', enName: 'Ice Cream', deDesc: 'Köstlich & süß', enDesc: 'Sweet treat' },
  { id: 'pizza', emoji: '🍕', category: 'starter', deName: 'Pizza', enName: 'Pizza Slice', deDesc: 'Knusprig lecker', enDesc: 'Crispy slice' },
  { id: 'fire_truck', emoji: '🚒', category: 'starter', deName: 'Feuerwehr', enName: 'Fire Engine', deDesc: 'Tatü tata!', enDesc: 'Wee-woo wee-woo!' },
  { id: 'butterfly', emoji: '🦋', category: 'starter', deName: 'Schmetterling', enName: 'Butterfly', deDesc: 'Flattert im Wind', enDesc: 'Fluttering friend' },
  { id: 'superhero', emoji: '🦸', category: 'starter', deName: 'Superheld', enName: 'Superhero', deDesc: 'Mutig & stark', enDesc: 'Brave & strong' },
  { id: 'dolphin', emoji: '🐬', category: 'starter', deName: 'Delfin', enName: 'Dolphin', deDesc: 'Schwimmt fröhlich', enDesc: 'Joyful swimmer' },
  { id: 'teddy', emoji: '🧸', category: 'starter', deName: 'Kuschelbär', enName: 'Teddy Bear', deDesc: 'Kuschelzeit', enDesc: 'Cuddle buddy' },
  { id: 'cupcake', emoji: '🧁', category: 'starter', deName: 'Muffin', enName: 'Cupcake', deDesc: 'Zuckersüß', enDesc: 'Sweet cupcake' },
  { id: 'sunshine', emoji: '☀️', category: 'starter', deName: 'Sonne', enName: 'Sunny', deDesc: 'Warmer Sommertag', enDesc: 'Bright sunny day' },
  { id: 'heart', emoji: '💖', category: 'starter', deName: 'Funkelherz', enName: 'Sparkle Heart', deDesc: 'Mit ganz viel Liebe', enDesc: 'With lots of love' },
  { id: 'car', emoji: '🚗', category: 'starter', deName: 'Flitzer', enName: 'Race Car', deDesc: 'Brumm brumm!', enDesc: 'Vroom vroom!' }
];

export function getUnlockedStickerIds() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_UNLOCKED);
    if (!raw) {
      // Default: starter stickers unlocked immediately
      const defaultUnlocked = STICKER_CATALOG.filter(s => s.category === 'starter').map(s => s.id);
      localStorage.setItem(STORAGE_KEY_UNLOCKED, JSON.stringify(defaultUnlocked));
      return defaultUnlocked;
    }
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list : [];
  } catch (e) {
    return STICKER_CATALOG.filter(s => s.category === 'starter').map(s => s.id);
  }
}

export function isStickerUnlocked(stickerId) {
  const ids = getUnlockedStickerIds();
  return ids.includes(stickerId);
}

export function getStickerById(stickerId) {
  return STICKER_CATALOG.find(s => s.id === stickerId) || null;
}

export function unlockSticker(stickerId, force = false) {
  const sticker = getStickerById(stickerId);
  if (!sticker) return false;

  const currentIds = getUnlockedStickerIds();
  if (currentIds.includes(stickerId)) {
    return false; // already unlocked
  }

  // If not forced (meaning it was earned via gameplay), route to pending parent approval
  if (!force) {
    notifyMilestoneAchieved(sticker);
    return false;
  }

  const updated = [...currentIds, stickerId];
  try {
    localStorage.setItem(STORAGE_KEY_UNLOCKED, JSON.stringify(updated));
  } catch (e) {
    console.warn('Failed to save unlocked stickers to localStorage', e);
  }

  // Dispatch global event
  window.dispatchEvent(new CustomEvent('tc-sticker-unlocked', {
    detail: { sticker, allUnlocked: updated }
  }));

  // Show cheerful floating banner toast
  showStickerNotification(sticker);
  return true;
}

export function notifyMilestoneAchieved(sticker) {
  const isDe = (getAppLanguage() || 'de').startsWith('de');

  // Register in kidsStore pending awards if available
  try {
    const raw = localStorage.getItem('tc-kids-pending-awards');
    const pending = raw ? JSON.parse(raw) : [];
    if (!pending.some(p => p.badgeId === sticker.id && !p.reviewed)) {
      pending.unshift({
        id: 'award-' + Date.now(),
        badgeId: sticker.id,
        name: isDe ? sticker.deName : sticker.enName,
        emoji: sticker.emoji,
        desc: isDe ? sticker.deDesc : sticker.enDesc,
        earnedAt: Date.now(),
        dateStr: new Date().toLocaleDateString(),
        timeStr: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        reviewed: false
      });
      localStorage.setItem('tc-kids-pending-awards', JSON.stringify(pending));
      window.dispatchEvent(new CustomEvent('tc-kids-pending-award', { detail: sticker }));
    }
  } catch (e) {}

  // Show notification for child to show parent
  const existing = document.getElementById('tc-sticker-unlock-toast');
  if (existing) existing.remove();

  const toast = document.createElement('aside');
  toast.id = 'tc-sticker-unlock-toast';
  toast.setAttribute('aria-label', isDe ? 'Belohnung verdient' : 'Reward earned');
  toast.style.cssText = `
    position: fixed;
    top: 14px;
    left: 50%;
    transform: translateX(-50%) translateY(-20px);
    background: linear-gradient(135deg, #FEF3C7, #FDE68A);
    color: #92400E;
    border: 3px solid #F59E0B;
    border-radius: 20px;
    padding: 10px 18px;
    box-shadow: 0 10px 30px rgba(0,0,0,0.35);
    display: flex;
    align-items: center;
    gap: 12px;
    z-index: 999999;
    font-family: 'Comic Sans MS', 'Chalkboard SE', 'Arial Rounded MT Bold', sans-serif;
    font-size: 0.95rem;
    font-weight: 800;
    opacity: 0;
    transition: all 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275);
    max-width: 90vw;
    box-sizing: border-box;
    cursor: pointer;
  `;

  const title = isDe ? '🎉 Belohnung verdient!' : '🎉 Reward Earned!';
  const name = isDe ? sticker.deName : sticker.enName;
  const prompt = isDe ? 'Zeig es deinen Eltern zum Verleihen 👨‍👩‍👧' : 'Show a parent to award it 👨‍👩‍👧';

  toast.innerHTML = `
    <span style="font-size: 2.2rem; filter: drop-shadow(0 2px 4px rgba(0,0,0,0.2));">${sticker.emoji}</span>
    <div style="display:flex; flex-direction:column; line-height: 1.2;">
      <span style="font-size:0.75rem; color:#B45309; text-transform:uppercase; letter-spacing:0.5px;">${title}</span>
      <span style="font-size:1.05rem; color:#78350F;">${name}</span>
      <span style="font-size:0.72rem; color:#92400E; font-weight:700;">${prompt}</span>
    </div>
  `;

  document.body.appendChild(toast);
  requestAnimationFrame(() => {
    toast.style.opacity = '1';
    toast.style.transform = 'translateX(-50%) translateY(0)';
  });
  setTimeout(() => {
    if (toast.parentNode) {
      toast.style.opacity = '0';
      toast.style.transform = 'translateX(-50%) translateY(-20px)';
      setTimeout(() => toast.remove(), 400);
    }
  }, 6500);
}

export function parentAwardSticker(stickerId, customPraise = '') {
  const sticker = getStickerById(stickerId);
  if (!sticker) return false;

  // Force unlock into album
  unlockSticker(stickerId, true);

  // Remove from pending
  try {
    const raw = localStorage.getItem('tc-kids-pending-awards');
    if (raw) {
      const pending = JSON.parse(raw).filter(p => p.badgeId !== stickerId);
      localStorage.setItem('tc-kids-pending-awards', JSON.stringify(pending));
    }
  } catch (e) {}

  return true;
}

export function showStickerNotification(sticker) {
  const isDe = (getAppLanguage() || 'de').startsWith('de');
  const existing = document.getElementById('tc-sticker-unlock-toast');
  if (existing) existing.remove();

  const toast = document.createElement('aside');
  toast.id = 'tc-sticker-unlock-toast';
  toast.setAttribute('aria-label', isDe ? 'Sticker freigeschaltet' : 'Sticker unlocked');
  toast.style.cssText = `
    position: fixed;
    top: 14px;
    left: 50%;
    transform: translateX(-50%) translateY(-20px);
    background: linear-gradient(135deg, #FFEAA7, #FFD32A);
    color: #2D3436;
    border: 3px solid #FF9F1A;
    border-radius: 20px;
    padding: 10px 18px;
    box-shadow: 0 10px 30px rgba(0,0,0,0.35);
    display: flex;
    align-items: center;
    gap: 12px;
    z-index: 999999;
    font-family: 'Comic Sans MS', 'Chalkboard SE', 'Arial Rounded MT Bold', sans-serif;
    font-size: 0.95rem;
    font-weight: 800;
    opacity: 0;
    transition: all 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275);
    max-width: 90vw;
    box-sizing: border-box;
    cursor: pointer;
  `;

  const title = isDe ? 'Neuer Sticker freigeschaltet!' : 'New Sticker Unlocked!';
  const name = isDe ? sticker.deName : sticker.enName;
  const cta = isDe ? 'Zum Album 🌟' : 'To Album 🌟';

  toast.innerHTML = `
    <span style="font-size: 2.2rem; filter: drop-shadow(0 2px 4px rgba(0,0,0,0.2));">${sticker.emoji}</span>
    <div style="display:flex; flex-direction:column; line-height: 1.2;">
      <span style="font-size:0.75rem; color:#D35400; text-transform:uppercase; letter-spacing:0.5px;">${title}</span>
      <span style="font-size:1.05rem; color:#1E272E;">${name}</span>
    </div>
    <a href="/preschool-games/stickers" style="background:#FF4757; color:#fff; text-decoration:none; padding:6px 12px; border-radius:12px; font-size:0.8rem; font-weight:800; white-space:nowrap; box-shadow:0 2px 6px rgba(255,71,87,0.4); margin-left:4px;">
      ${cta}
    </a>
  `;

  document.body.appendChild(toast);

  // Animate in
  requestAnimationFrame(() => {
    toast.style.opacity = '1';
    toast.style.transform = 'translateX(-50%) translateY(0)';
  });

  // Auto-dismiss after 6 seconds
  setTimeout(() => {
    if (toast.parentNode) {
      toast.style.opacity = '0';
      toast.style.transform = 'translateX(-50%) translateY(-20px)';
      setTimeout(() => toast.remove(), 400);
    }
  }, 6000);
}
