/**
 * Keyboard + pointer + on-screen pads, flattened into three signals the game
 * loop reads every frame: `axis` (-1..1), `aim` (lane target, or null) and
 * `firing`.
 */
export class Input {
  constructor(target = window) {
    this.axis = 0;
    this.aim = null;      // normalized -1..1 across the lane, pointer only
    this.firing = false;
    this.touch = false;

    this._keys = new Set();
    this._pads = { left: false, right: false, fire: false };
    this._pointer = null;

    const isMove = (k) => k === 'ArrowLeft' || k === 'ArrowRight' || k === 'a' || k === 'd' || k === 'A' || k === 'D';
    const isFire = (k) => k === ' ' || k === 'Spacebar' || k === 'ArrowUp' || k === 'w' || k === 'W';

    this._onKeyDown = (e) => {
      if (e.repeat) return;
      if (!isMove(e.key) && !isFire(e.key)) return;
      e.preventDefault();
      this._keys.add(e.key);
      // Touching the keyboard hands steering back to the keyboard, so a
      // forgotten drag target can never keep tugging the blob sideways.
      this._pointer = null;
      this.aim = null;
      this._sync();
    };
    this._onKeyUp = (e) => {
      this._keys.delete(e.key);
      this._sync();
    };

    window.addEventListener('keydown', this._onKeyDown, { passive: false });
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', () => this.reset());

    // Drag anywhere on the canvas to steer; holding also sprays.
    const onDown = (e) => {
      if (e.pointerType === 'touch') this.markTouch();
      this._pointer = e.pointerId;
      target.setPointerCapture?.(e.pointerId);
      this._aimFrom(e);
      this.firing = true;
    };
    const onMove = (e) => {
      if (this._pointer !== e.pointerId) return;
      this._aimFrom(e);
    };
    const onUp = (e) => {
      if (e && this._pointer !== e.pointerId) return;
      this._pointer = null;
      this.aim = null;
      this._sync();
    };

    target.addEventListener('pointerdown', onDown);
    target.addEventListener('pointermove', onMove);
    target.addEventListener('pointerup', onUp);
    target.addEventListener('pointercancel', onUp);
    // Safety net: a release that lands outside the canvas (or a lost capture)
    // must still stop the drag, or the blob keeps chasing the last mouse x.
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    target.addEventListener('lostpointercapture', onUp);

    // On-screen pads (mobile).
    for (const pad of document.querySelectorAll('[data-hold]')) {
      const name = pad.dataset.hold;
      const set = (v) => (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.markTouch();
        this._pads[name] = v;
        this._sync();
      };
      pad.addEventListener('pointerdown', set(true));
      pad.addEventListener('pointerup', set(false));
      pad.addEventListener('pointerleave', set(false));
      pad.addEventListener('pointercancel', set(false));
    }

    if (window.matchMedia('(pointer: coarse)').matches) this.markTouch();
  }

  markTouch() {
    if (this.touch) return;
    this.touch = true;
    document.body.classList.add('touch');
    const hint = document.getElementById('hint');
    if (hint) hint.textContent = 'drag to move · hold to spray';
  }

  _aimFrom(e) {
    const w = window.innerWidth || 1;
    this.aim = Math.max(-1, Math.min(1, (e.clientX / w) * 2 - 1));
  }

  _sync() {
    if (this._pointer === null) this.aim = null;   // aim only lives while dragging
    const left = this._keys.has('ArrowLeft') || this._keys.has('a') || this._keys.has('A') || this._pads.left;
    const right = this._keys.has('ArrowRight') || this._keys.has('d') || this._keys.has('D') || this._pads.right;
    this.axis = (right ? 1 : 0) - (left ? 1 : 0);
    if (this.axis !== 0) this.aim = null;   // keys win over an old drag target

    const keyFire = this._keys.has(' ') || this._keys.has('Spacebar')
      || this._keys.has('ArrowUp') || this._keys.has('w') || this._keys.has('W');
    this.firing = keyFire || this._pads.fire || this._pointer !== null;
  }

  reset() {
    this._keys.clear();
    this._pads.left = this._pads.right = this._pads.fire = false;
    this._pointer = null;
    this.aim = null;
    this._sync();
  }
}
