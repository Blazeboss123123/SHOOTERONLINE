// Key bindings. The game reads fixed action codes (the default keys); this file maps the key really pressed to its action.
(function (BW) {
  'use strict';
  const GROUPS = [
    ['Movement', [['KeyW', 'Forward'], ['KeyS', 'Back'], ['KeyA', 'Left'], ['KeyD', 'Right'], ['ShiftLeft', 'Sprint', 'Double-tap for a tactical sprint. Steadies a scope'], ['Space', 'Jump, climb, respawn'], ['KeyC', 'Crouch', 'Slide while sprinting']]],
    ['Combat', [['Mouse0', 'Fire'], ['Mouse2', 'Aim'], ['KeyR', 'Reload'], ['Digit1', 'Primary weapon', 'The mouse wheel also swaps weapons'], ['Digit2', 'Sidearm'], ['KeyX', 'Knife', 'Hold it with Fire to slash. You run faster'], ['KeyG', 'Frag grenade', 'Hold to cook, release to throw'], ['KeyQ', 'Tactical grenade'], ['KeyV', 'Quick melee', 'One stab without switching weapon']]],
    ['Tools', [['KeyF', 'Pick up weapon'], ['Digit3', 'Recon Sweep', '3 kills in a row'], ['Digit4', 'Hammerfall', '5 kills in a row. Opens a map to pick the target'], ['Digit5', 'Hornet drone', '8 kills in a row'], ['KeyI', 'Inspect weapon'], ['Tab', 'Scoreboard'], ['Enter', 'Chat', 'Online matches only']]]
  ];
  const ACTIONS = GROUPS.flatMap(g => g[1].map(a => a[0])), FIXED = /^(Escape|F\d+|Meta.*|OS.*|ContextMenu|PrintScreen)$/;
  const B = BW.Binds = { groups: GROUPS, actions: ACTIONS, map: {}, rev: {}, listeners: [] };
  const index = () => { B.rev = {}; for (const a of ACTIONS) B.rev[B.map[a]] = a; };
  // Bindings saved before an action existed: give the new action its default key, or a free one if that is taken.
  const fill = saved => { const m = Object.assign({}, saved), used = new Set(Object.values(m)); for (const a of ACTIONS) if (m[a] === undefined) { const k = [a, 'KeyB', 'KeyZ', 'KeyT', 'KeyY', 'KeyH', 'KeyJ', 'KeyK', 'KeyL', 'KeyN', 'KeyM'].find(q => !used.has(q)); m[a] = k; used.add(k); } return m; };
  B.load = saved => { if (saved && typeof saved === 'object') saved = fill(saved); const used = new Set(), ok = saved && typeof saved === 'object' && ACTIONS.every(a => { const k = saved[a]; if (typeof k !== 'string' || !k || FIXED.test(k) || used.has(k)) return false; used.add(k); return true; }); for (const a of ACTIONS) B.map[a] = ok ? saved[a] : a; index(); };
  const read = () => { try { return JSON.parse(localStorage.getItem('bw_binds')); } catch (e) { return null; } };
  const changed = () => { index(); try { localStorage.setItem('bw_binds', JSON.stringify(B.map)); } catch (e) { /* private mode */ } B.listeners.forEach(f => f()); };
  // A key that already does something else trades places, so no action is ever left without a key.
  B.set = (action, key) => { if (!ACTIONS.includes(action) || FIXED.test(key)) return null; const other = B.rev[key], old = B.map[action]; B.map[action] = key; if (other && other !== action) B.map[other] = old; changed(); return other && other !== action ? other : ''; };
  B.reset = () => { B.load(null); changed(); };
  // Physical key -> action. A default key whose action moved elsewhere does nothing; unbound keys pass through (arrow keys).
  B.action = key => B.rev[key] || (ACTIONS.includes(key) ? '' : key);
  const N = { Space: 'SPACE', ShiftLeft: 'SHIFT', ShiftRight: 'R SHIFT', ControlLeft: 'CTRL', ControlRight: 'R CTRL', AltLeft: 'ALT', AltRight: 'R ALT', Enter: 'ENTER', Tab: 'TAB', CapsLock: 'CAPS', Backspace: 'BKSP', ArrowUp: '\u2191', ArrowDown: '\u2193', ArrowLeft: '\u2190', ArrowRight: '\u2192', Mouse0: 'ML', Mouse1: 'MW', Mouse2: 'MR', Mouse3: 'MOUSE 4', Mouse4: 'MOUSE 5', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: '\'', Backquote: '`', Backslash: '\\', IntlBackslash: '\\', Comma: ',', Period: '.', Slash: '/' };
  B.label = key => N[key] || key.replace(/^Key|^Digit/, '').replace(/^Numpad/, 'NUM ').toUpperCase();
  B.name = action => B.label(B.map[action] || action);
  B.load(read());
})(globalThis.BW = globalThis.BW || {});
