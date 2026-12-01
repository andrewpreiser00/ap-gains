/*
  AP Gains: screens and behavior.

  The training program is in program.js, the number reader in reader.js and
  saving in store.js. This file draws the five screens and wires them up.

  House rule: nothing here measures or shows clock values. Only calendar
  dates are used.
*/
(function () {
  'use strict';

  var PROGRAM = window.PROGRAM;
  var Reader = window.Reader;
  var Store = window.Store;
  var appEl = document.getElementById('app');

  var UI_KEY = 'apgains.ui.v1';     // remembers where the Workout screen was scrolled to
  var WORKOUTS = [];                // cleaned copy of the program
  var LIFTS = {};                   // lift id -> lift
  var notice = '';                  // one line shown once at the top of Home
  var restoreScroll = false;        // true only while starting up
  var keptScroll = false;
  var historyLift = '';             // last lift picked on the History screen
  var redrawCharts = null;
  var cleanup = null;               // undoes listeners of the screen being left
  var sheetEl = null;
  var sheetReturnFocus = null;
  var listening = null;             // { rec, btn } while the in-app mic is on
  var lastDownloadUrl = '';

  /* ====================================================================
     Small helpers
     ==================================================================== */

  function add(node, kids) {
    if (kids == null) return node;
    if (!Array.isArray(kids)) kids = [kids];
    kids.forEach(function (c) {
      if (c == null || c === false || c === '') return;
      node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return node;
  }

  // el('p', { class: 'x', text: 'Hello', onclick: fn }, [children])
  function el(tag, props, kids) {
    var n = document.createElement(tag);
    if (props) {
      Object.keys(props).forEach(function (k) {
        var v = props[k];
        if (v == null || v === false) return;
        if (k === 'class') n.className = v;
        else if (k === 'text') n.textContent = v;
        else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), v);
        else if (v === true) n.setAttribute(k, '');
        else n.setAttribute(k, String(v));
      });
    }
    return add(n, kids);
  }

  var SVG_NS = 'http://www.w3.org/2000/svg';
  function sv(tag, attrs, text) {
    var n = document.createElementNS(SVG_NS, tag);
    if (attrs) Object.keys(attrs).forEach(function (k) { if (attrs[k] != null) n.setAttribute(k, String(attrs[k])); });
    if (text != null) n.appendChild(document.createTextNode(String(text)));
    return n;
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function today() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  var DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function parts(ymd) {
    var p = String(ymd || '').split('-');
    return { y: +p[0], m: +p[1], d: +p[2] };
  }

  // "Mon, Nov 30" and the year too when it is not this year.
  function fmtDate(ymd) {
    var p = parts(ymd);
    if (!p.y || !p.m || !p.d) return '';
    var d = new Date(p.y, p.m - 1, p.d);
    var s = DAY_NAMES[d.getDay()] + ', ' + MONTH_NAMES[d.getMonth()] + ' ' + d.getDate();
    if (p.y !== new Date().getFullYear()) s += ', ' + p.y;
    return s;
  }

  // "Nov 30" for chart axes.
  function fmtShort(ymd) {
    var p = parts(ymd);
    if (!p.y || !p.m || !p.d) return '';
    return MONTH_NAMES[p.m - 1] + ' ' + p.d;
  }

  function fmtNum(v) {
    return String(Math.round(v * 100) / 100);
  }

  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

  /* ---------- the number reader, wrapped so it can never break a screen ---------- */

  function readNums(text, hint) {
    try { return (Reader && Reader.read(text, hint)) || null; } catch (e) { return null; }
  }
  function formatNums(nums) {
    try { return nums && Reader ? Reader.format(nums) : ''; } catch (e) { return ''; }
  }
  function statsOf(nums) {
    try { if (nums && Reader) return Reader.stats(nums); } catch (e) { /* fall through */ }
    return { topWeight: null, totalReps: 0, sets: 0 };
  }
  function groupsOf(nums) {
    try { return nums && Reader ? Reader.groups(nums) : []; } catch (e) { return []; }
  }

  /* ====================================================================
     The program
     ==================================================================== */

  function posInt(v) {
    var n = Number(v);
    return isFinite(n) && n > 0 ? Math.round(n) : null;
  }

  function loadProgram() {
    if (!PROGRAM || !Array.isArray(PROGRAM.workouts) || !PROGRAM.workouts.length) return false;
    var seenW = {};
    PROGRAM.workouts.forEach(function (w, wi) {
      if (!w || !w.name) return;
      var wid = String(w.id || 'workout-' + (wi + 1));
      while (seenW[wid]) wid += '-again';
      seenW[wid] = true;
      var lifts = [];
      (Array.isArray(w.lifts) ? w.lifts : []).forEach(function (l) {
        if (!l || !l.name) return;
        var id = String(l.id || wid + '-' + l.name).trim();
        while (LIFTS[id]) id += '-again';   // two lifts must never share one history
        var sets = posInt(l.sets);
        var lo = posInt(l.repsLow);
        var hi = posInt(l.repsHigh);
        if (lo == null) lo = hi;
        if (hi == null) hi = lo;
        if (lo != null && hi != null && lo > hi) { var t = lo; lo = hi; hi = t; }
        var target = l.target ? String(l.target)
          : (sets && lo ? sets + ' x ' + (lo === hi ? lo : lo + ' to ' + hi) : '');
        var lift = {
          id: id,
          workoutId: wid,
          name: String(l.name),
          machine: l.machine ? String(l.machine) : '',
          sets: sets,
          repsLow: lo,
          repsHigh: hi,
          target: target,
          why: l.why ? String(l.why) : '',
          cues: l.cues ? String(l.cues) : '',
          optional: l.optional ? (l.optional === true ? 'Optional' : String(l.optional)) : ''
        };
        LIFTS[id] = lift;
        lifts.push(lift);
      });
      WORKOUTS.push({
        id: wid,
        name: String(w.name),
        tag: w.tag ? String(w.tag) : '',
        day: w.day ? String(w.day) : '',
        focus: w.focus ? String(w.focus) : '',
        lifts: lifts
      });
    });
    return WORKOUTS.length > 0;
  }

  function workoutById(id) {
    for (var i = 0; i < WORKOUTS.length; i++) if (WORKOUTS[i].id === id) return WORKOUTS[i];
    return null;
  }

  function workoutIndex(id) {
    for (var i = 0; i < WORKOUTS.length; i++) if (WORKOUTS[i].id === id) return i;
    return -1;
  }

  function readerHint(lift) {
    if (!lift || !lift.sets || !lift.repsLow || !lift.repsHigh) return undefined;
    return { sets: lift.sets, repsMin: lift.repsLow, repsMax: lift.repsHigh };
  }

  /* ====================================================================
     Looking things up in the history
     ==================================================================== */

  function findItem(session, liftId) {
    for (var i = 0; i < session.items.length; i++) if (session.items[i].liftId === liftId) return session.items[i];
    return null;
  }

  function hasText(item) { return !!(item && item.text && item.text.trim()); }

  // Most recent written update for a lift, looking only at sessions before index `before`.
  function lastUpdate(liftId, before) {
    var list = Store.sessions();
    for (var i = (before == null ? list.length : before) - 1; i >= 0; i--) {
      var it = findItem(list[i], liftId);
      if (hasText(it)) return { session: list[i], item: it, index: i };
    }
    return null;
  }

  // Most recent update with readable numbers, before index `before`.
  function lastNumbers(liftId, before) {
    var list = Store.sessions();
    for (var i = (before == null ? list.length : before) - 1; i >= 0; i--) {
      var it = findItem(list[i], liftId);
      if (hasText(it) && it.nums) return { session: list[i], item: it, index: i };
    }
    return null;
  }

  // Every written update for a lift, newest first.
  function updatesFor(liftId) {
    var list = Store.sessions();
    var out = [];
    for (var i = list.length - 1; i >= 0; i--) {
      var it = findItem(list[i], liftId);
      if (hasText(it)) out.push({ session: list[i], item: it, index: i });
    }
    return out;
  }

  function lastDone(workoutId) {
    var list = Store.sessions();
    for (var i = list.length - 1; i >= 0; i--) if (list[i].workoutId === workoutId) return list[i].date;
    return '';
  }

  // The workout after the most recently finished one, in program order.
  function nextUp() {
    var list = Store.sessions();
    for (var i = list.length - 1; i >= 0; i--) {
      var idx = workoutIndex(list[i].workoutId);
      if (idx >= 0) return WORKOUTS[(idx + 1) % WORKOUTS.length].id;
    }
    return WORKOUTS[0].id;
  }

  // "up 2 reps from last session", "down 5 lb and up 3 reps from last session", "same as last session"
  function versus(cur, prev, tail) {
    var a = statsOf(cur);
    var b = statsOf(prev);
    if (!a.sets || !b.sets) return '';
    var out = [];
    if (a.topWeight != null && b.topWeight != null && a.topWeight !== b.topWeight) {
      out.push((a.topWeight > b.topWeight ? 'up ' : 'down ') + fmtNum(Math.abs(a.topWeight - b.topWeight)) + ' lb');
    }
    if (a.totalReps !== b.totalReps) {
      var dr = Math.abs(a.totalReps - b.totalReps);
      out.push((a.totalReps > b.totalReps ? 'up ' : 'down ') + plural(dr, 'rep', 'reps'));
    }
    if (!out.length) return 'same as ' + tail;
    return out.join(' and ') + ' from ' + tail;
  }

  function capFirst(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }

  // One short hint, only when numbers were read from the previous update.
  function progression(lift, last) {
    if (!last || !last.item.nums || lift.optional || !lift.repsHigh) return '';
    var sets = last.item.nums.sets;
    if (!Array.isArray(sets) || !sets.length) return '';
    var allAtTop = sets.every(function (s) { return s.r >= lift.repsHigh; });
    return allAtTop ? 'Add weight today (smallest jump).' : 'Same weight, beat last time by a rep.';
  }

  /* ====================================================================
     Confirmation sheet (slides up from the bottom, within thumb reach)
     ==================================================================== */

  function closeSheet() {
    if (!sheetEl) return;
    sheetEl.remove();
    sheetEl = null;
    document.removeEventListener('keydown', sheetKeys);
    if (sheetReturnFocus && document.contains(sheetReturnFocus)) {
      try { sheetReturnFocus.focus(); } catch (e) { /* not focusable any more */ }
    }
    sheetReturnFocus = null;
  }

  function sheetKeys(e) {
    if (e.key === 'Escape') closeSheet();
  }

  // opts: { title, body, actions: [{ label, kind: 'primary' | 'danger' | '', fn }] }
  function openSheet(opts) {
    closeSheet();
    sheetReturnFocus = document.activeElement;
    var box = el('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': opts.title }, [
      el('h2', { text: opts.title }),
      opts.body ? el('p', { text: opts.body }) : null
    ]);
    var buttons = [];
    opts.actions.forEach(function (a) {
      var b = el('button', {
        type: 'button',
        class: 'btn' + (a.kind ? ' ' + a.kind : ''),
        text: a.label,
        onclick: function () { closeSheet(); if (a.fn) a.fn(); }
      });
      buttons.push(b);
      box.appendChild(b);
    });
    sheetEl = el('div', { class: 'scrim' }, [box]);
    sheetEl.addEventListener('click', function (e) { if (e.target === sheetEl) closeSheet(); });
    document.body.appendChild(sheetEl);
    document.addEventListener('keydown', sheetKeys);
    // Put focus on the safest choice (the last button is always the "do nothing" one).
    if (buttons.length) { try { buttons[buttons.length - 1].focus(); } catch (e) { /* fine */ } }
  }

  /* ====================================================================
     Shared page pieces
     ==================================================================== */

  function show(kids, pageClass) {
    appEl.textContent = '';
    appEl.className = 'page' + (pageClass ? ' ' + pageClass : '');
    // Design system: the workout itself is dark, every browsing screen is light.
    var dark = /(^| )workout( |$)/.test(pageClass || '');
    document.documentElement.setAttribute('data-mode', dark ? 'dark' : 'light');
    add(appEl, kids);
  }

  function topBar(title, kicker) {
    return el('header', { class: 'bar' }, [
      kicker ? el('p', { class: 'kicker', text: kicker }) : null,
      el('h1', { text: title })
    ]);
  }

  // A label on the left and its value on the right.
  function kv(label, value) {
    return el('p', { class: 'kv' }, [el('span', { class: 'k', text: label }), el('span', { class: 'v', text: value })]);
  }

  // A big button pinned to the bottom edge, so going back never needs a stretch.
  function bottomBack(href, label) {
    return el('nav', { class: 'dock', 'aria-label': 'Back' }, [
      el('a', { class: 'btn', href: href, text: label })
    ]);
  }

  function storageWarning() {
    if (Store.ok()) return null;
    return el('p', { class: 'warn', role: 'alert', text: 'This browser is not letting the app save. Updates will be lost when you close it. Check that Private Browsing is off.' });
  }

  /* ====================================================================
     1. Home
     ==================================================================== */

  function viewHome() {
    var active = Store.active();
    var next = nextUp();
    var kids = [topBar('AP Gains', 'Upper / lower split')];

    if (notice) {
      kids.push(el('p', { class: 'notice', role: 'status', text: notice }));
      notice = '';
    }
    kids.push(storageWarning());

    var cards = el('div', { class: 'cards' });
    WORKOUTS.forEach(function (w) {
      var inProgress = !!(active && active.workoutId === w.id);
      var isNext = !active && w.id === next;
      var done = lastDone(w.id);
      var highlight = inProgress || isNext;
      var rows = [
        w.day ? kv('Suggested day', w.day) : null,
        w.focus ? kv('Focus', w.focus) : null,
        kv('Last done', done ? fmtDate(done) : 'Not yet')
      ];
      var top = highlight
        ? [el('div', { class: 'hero' }, [
            el('span', { class: 'badge', text: inProgress ? 'In progress' : 'Next up' }),
            el('h2', { text: w.name }),
            w.tag ? el('p', { class: 'hero-sub', text: w.tag }) : null
          ])]
        : [el('h2', null, [w.name, w.tag ? el('span', { class: 'tag', text: w.tag }) : null])];
      var card = el('a', {
        class: 'card' + (highlight ? ' next' : ''),
        href: '#/workout/' + encodeURIComponent(w.id),
        'aria-current': highlight ? 'true' : null
      }, top.concat(rows, highlight ? [el('span', { class: 'cta', text: inProgress ? 'Resume workout' : 'Start workout' })] : []));
      card.addEventListener('click', function (e) {
        var a = Store.active();
        if (a && a.workoutId !== w.id && workoutById(a.workoutId)) {
          e.preventDefault();
          askSwitch(a, w);
        }
      });
      cards.appendChild(card);
    });
    kids.push(cards);

    // Pinned to the bottom edge so the three links are always under the thumb.
    kids.push(el('nav', { class: 'dock three', 'aria-label': 'More' }, [
      el('a', { class: 'btn', href: '#/history', text: 'History' }),
      el('a', { class: 'btn', href: '#/how', text: 'How to run it' }),
      el('a', { class: 'btn', href: '#/settings', text: 'Settings' })
    ]));

    show(kids, 'home docked');
  }

  // One workout is open and he tapped a different one.
  function askSwitch(active, wanted) {
    var open = workoutById(active.workoutId);
    openSheet({
      title: open.name + ' is still open',
      body: 'Finish or discard it before starting ' + wanted.name + '.',
      actions: [
        { label: 'Go back to ' + open.name, kind: 'primary', fn: function () { location.hash = '#/workout/' + encodeURIComponent(open.id); } },
        { label: 'Discard ' + open.name + ' and start ' + wanted.name, kind: 'danger', fn: function () {
          Store.saveActive(null);
          location.hash = '#/workout/' + encodeURIComponent(wanted.id);
        } },
        { label: 'Cancel' }
      ]
    });
  }

  /* ====================================================================
     2. Workout (the checklist)
     ==================================================================== */

  function blankItem() {
    return { done: false, text: '', swap: '', nums: null, manual: false, autoKey: '', autoDone: false };
  }

  function readUi() {
    try { return JSON.parse(localStorage.getItem(UI_KEY) || 'null'); } catch (e) { return null; }
  }
  function saveUi(workoutId) {
    try { localStorage.setItem(UI_KEY, JSON.stringify({ w: workoutId, y: Math.round(window.pageYOffset || 0) })); } catch (e) { /* not important */ }
  }

  function buildSession(w, active, date) {
    return {
      date: date,
      workoutId: w.id,
      name: w.name,
      items: w.lifts.map(function (l) {
        var it = active.items[l.id] || blankItem();
        var text = it.text && it.text.trim() ? it.text : '';
        return {
          liftId: l.id,
          name: l.name,
          machine: l.machine,
          target: l.target,
          optional: l.optional,
          done: !!it.done,
          text: text,
          swap: (it.swap || '').trim(),
          nums: text ? (it.nums || null) : null,
          manual: !!(text && it.manual)
        };
      })
    };
  }

  function viewWorkout(id) {
    var w = workoutById(id);
    if (!w) { history.replaceState(null, '', '#/'); viewHome(); return; }

    var open = Store.active();
    if (open && open.workoutId !== w.id && workoutById(open.workoutId)) {
      // Another workout is in progress. Show Home and ask what to do.
      history.replaceState(null, '', '#/');
      viewHome();
      askSwitch(open, w);
      return;
    }

    var afterMount = [];
    var micButtons = [];

    function getItem(liftId) {
      var a = Store.active();
      return (a && a.workoutId === w.id && a.items[liftId]) || null;
    }

    // Change one lift's saved state. Everything is written to the device right away.
    function touch(liftId, change) {
      var a = Store.active();
      if (!a || a.workoutId !== w.id) a = { workoutId: w.id, date: today(), items: {} };
      var it = a.items[liftId] || (a.items[liftId] = blankItem());
      change(it);
      if (!it.done && !(it.text && it.text.trim()) && !(it.swap && it.swap.trim())) delete a.items[liftId];
      Store.saveActive(Object.keys(a.items).length ? a : null);
      discardBtn.hidden = !Store.active();
      saveWarn.hidden = Store.ok();
    }

    /* ---------- one row per lift ---------- */

    function liftRow(lift) {
      var last = lastUpdate(lift.id);
      var hint = readerHint(lift);
      var start = getItem(lift.id) || blankItem();
      var uid = lift.id.replace(/[^a-zA-Z0-9_-]/g, '_');

      var li = el('li', { class: 'lift' });

      var chk = el('input', { type: 'checkbox', class: 'check', id: 'c-' + uid, 'aria-label': 'Done: ' + lift.name });
      chk.checked = !!start.done;

      var machineP = el('p', { class: 'machine' });
      var insteadP = el('p', { class: 'instead' });

      var head = el('div', { class: 'lift-head' }, [
        chk,
        el('div', { class: 'lift-title' }, [
          lift.optional ? el('span', { class: 'opt', text: lift.optional }) : null,
          el('h2', null, [el('label', { for: 'c-' + uid, text: lift.name })]),
          machineP,
          insteadP,
          lift.target ? el('p', { class: 'target', text: lift.target }) : null
        ])
      ]);
      li.appendChild(head);

      if (last) {
        li.appendChild(el('p', { class: 'last' }, [
          el('span', { class: 'k', text: 'Last time, ' + fmtDate(last.session.date) }),
          el('span', { class: 'last-text', text: last.item.text }),
          last.item.swap ? el('span', { class: 'last-swap', text: 'Used: ' + last.item.swap }) : null
        ]));
      }

      var tip = progression(lift, last);
      if (tip) li.appendChild(el('p', { class: 'hint', text: tip }));

      var ta = el('textarea', {
        id: 't-' + uid,
        class: 'update',
        rows: '1',
        placeholder: 'Type or dictate',
        enterkeyhint: 'done',
        autocapitalize: 'sentences',
        autocomplete: 'off'
      });
      ta.value = start.text || '';

      var mic = el('button', { type: 'button', class: 'mic', 'aria-label': 'Dictate what I did for ' + lift.name, 'aria-pressed': 'false' }, [micIcon()]);
      micButtons.push(mic);

      li.appendChild(el('label', { class: 'k field-label', for: 't-' + uid, text: 'What I did' }));
      li.appendChild(el('div', { class: 'field' }, [ta, mic]));

      var readLine = el('p', { class: 'readas', hidden: true });
      var fixBox = el('div', { class: 'fix', hidden: true });
      li.appendChild(readLine);
      li.appendChild(fixBox);

      var sameBtn = el('button', { type: 'button', class: 'chip', text: 'Same as last time', hidden: true });
      var swapBtn = el('button', { type: 'button', class: 'chip', text: 'Swap machine', 'aria-expanded': 'false' });
      var whyBtn = (lift.why || lift.cues)
        ? el('button', { type: 'button', class: 'chip', text: 'Why and how', 'aria-expanded': 'false' })
        : null;
      li.appendChild(el('div', { class: 'chips' }, [sameBtn, swapBtn, whyBtn]));

      var swapIn = el('input', {
        type: 'text',
        id: 's-' + uid,
        class: 'swap-input',
        placeholder: 'Machine name',
        autocomplete: 'off',
        enterkeyhint: 'done'
      });
      swapIn.value = start.swap || '';
      var swapBox = el('div', { class: 'panel', hidden: true }, [
        el('label', { class: 'k', for: 's-' + uid, text: 'Using today instead' }),
        swapIn,
        el('p', { class: 'small', text: 'Your update still files under ' + lift.name + '. Clear the box to undo.' })
      ]);
      li.appendChild(swapBox);

      var whyBox = null;
      if (whyBtn) {
        whyBox = el('div', { class: 'panel', hidden: true }, [
          lift.why ? el('p', null, [el('span', { class: 'k', text: 'Why ' }), lift.why]) : null,
          lift.cues ? el('p', null, [el('span', { class: 'k', text: 'How ' }), lift.cues]) : null
        ]);
        li.appendChild(whyBox);
      }

      /* ----- drawing the parts that change ----- */

      function grow() {
        ta.style.height = 'auto';
        ta.style.height = Math.max(ta.scrollHeight, 52) + 'px';
      }

      function drawMachine(cur) {
        var swap = cur && cur.swap ? cur.swap.trim() : '';
        if (swap) {
          machineP.textContent = 'Today: ' + swap;
          machineP.classList.add('swapped');
          insteadP.textContent = lift.machine ? 'Instead of ' + lift.machine : '';
          insteadP.hidden = !lift.machine;
        } else {
          machineP.textContent = lift.machine;
          machineP.classList.remove('swapped');
          insteadP.hidden = true;
        }
        machineP.hidden = !machineP.textContent;
      }

      function drawReadAs(cur) {
        readLine.textContent = '';
        var shown = cur && hasText(cur) ? formatNums(cur.nums) : '';
        if (shown) {
          add(readLine, [
            el('span', { class: 'readas-text', text: 'Read as: ' + shown + (cur.manual ? ' (corrected)' : '') }),
            el('button', { type: 'button', class: 'link', text: 'Fix', 'aria-label': 'Fix the numbers read for ' + lift.name, onclick: openFix })
          ]);
          readLine.hidden = false;
        } else if (cur && hasText(cur) && cur.manual) {
          // He removed the numbers himself. Keep a way to bring them back.
          add(readLine, [
            el('span', { class: 'readas-text', text: 'No numbers kept.' }),
            el('button', { type: 'button', class: 'link', text: 'Fix', 'aria-label': 'Fix the numbers read for ' + lift.name, onclick: openFix })
          ]);
          readLine.hidden = false;
        } else {
          readLine.hidden = true;
          fixBox.hidden = true;
        }
      }

      function refresh() {
        var cur = getItem(lift.id);
        var done = !!(cur && cur.done);
        li.classList.toggle('done', done);
        if (chk.checked !== done) chk.checked = done;
        drawMachine(cur);
        drawReadAs(cur);
        sameBtn.hidden = !(last && !ta.value.trim());
      }

      /* ----- the update field ----- */

      function onText() {
        var val = ta.value;
        grow();
        var cur = getItem(lift.id);
        if ((cur ? cur.text : '') === val) return;
        touch(lift.id, function (it) {
          it.text = val;
          if (!val.trim()) {
            it.nums = null;
            it.manual = false;
            it.autoKey = '';
            if (it.autoDone) { it.done = false; it.autoDone = false; }
            return;
          }
          var auto = readNums(val, hint);
          var key = formatNums(auto);
          // A correction he made by hand stays until the numbers in the text change.
          if (!(it.manual && it.autoKey === key)) {
            it.nums = auto;
            it.manual = false;
            it.autoKey = '';
          }
          // Saving an update also checks the box.
          if (!it.done) { it.done = true; it.autoDone = true; }
        });
        refresh();
      }
      ['input', 'change', 'blur', 'compositionend'].forEach(function (ev) { ta.addEventListener(ev, onText); });
      ta.addEventListener('keydown', function (e) {
        // Return closes the keyboard instead of adding a line.
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); ta.blur(); }
      });

      chk.addEventListener('change', function () {
        var want = chk.checked;
        touch(lift.id, function (it) { it.done = want; it.autoDone = false; });
        refresh();
      });

      sameBtn.addEventListener('click', function () {
        if (!last) return;
        ta.value = last.item.text;
        onText();
      });

      /* ----- swap machine ----- */

      function toggle(btn, box, focusEl) {
        var openNow = box.hidden;
        box.hidden = !openNow;
        btn.setAttribute('aria-expanded', openNow ? 'true' : 'false');
        if (openNow && focusEl) { try { focusEl.focus(); } catch (e) { /* fine */ } }
      }
      swapBtn.addEventListener('click', function () { toggle(swapBtn, swapBox, swapIn); });
      if (whyBtn) whyBtn.addEventListener('click', function () { toggle(whyBtn, whyBox, null); });

      function onSwap() {
        var val = swapIn.value;
        var cur = getItem(lift.id);
        if ((cur ? cur.swap : '') === val) return;
        touch(lift.id, function (it) { it.swap = val; });
        refresh();
      }
      ['input', 'change', 'blur', 'compositionend'].forEach(function (ev) { swapIn.addEventListener(ev, onSwap); });
      swapIn.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); swapIn.blur(); }
      });

      /* ----- correcting the numbers that were read ----- */

      function openFix() {
        var cur = getItem(lift.id);
        if (!cur) return;
        if (!fixBox.hidden) { fixBox.hidden = true; return; }
        fixBox.textContent = '';
        var rows = el('div', { class: 'fix-rows' });

        function addRow(g) {
          var wIn = el('input', { type: 'text', inputmode: 'decimal', class: 'fix-w', placeholder: 'Weight', 'aria-label': 'Weight in pounds', autocomplete: 'off' });
          wIn.value = g && g.w != null ? fmtNum(g.w) : '';
          var rIn = el('input', { type: 'text', class: 'fix-r', placeholder: 'Reps, like 8 8 7', 'aria-label': 'Reps for each set at this weight', autocomplete: 'off' });
          rIn.value = g && g.reps ? g.reps.join(' ') : '';
          rows.appendChild(el('div', { class: 'fix-row' }, [wIn, el('span', { class: 'unit', text: 'lb' }), rIn]));
          return wIn;
        }

        var groups = groupsOf(cur.nums);
        if (!groups.length) groups = [null];
        groups.forEach(addRow);

        function done() {
          var out = [];
          Array.prototype.forEach.call(rows.children, function (row) {
            var wv = parseFloat(String(row.querySelector('.fix-w').value).replace(',', '.'));
            var reps = String(row.querySelector('.fix-r').value).split(/[^0-9]+/).filter(Boolean).map(Number);
            out.push({ w: isFinite(wv) && wv > 0 ? wv : null, reps: reps });
          });
          var nums = null;
          try { nums = Reader ? Reader.fromGroups(out) : null; } catch (e) { nums = null; }
          touch(lift.id, function (it) {
            it.nums = nums;
            it.manual = true;
            it.autoKey = formatNums(readNums(it.text, hint));
          });
          fixBox.hidden = true;
          refresh();
        }

        function reread() {
          touch(lift.id, function (it) {
            it.nums = readNums(it.text, hint);
            it.manual = false;
            it.autoKey = '';
          });
          fixBox.hidden = true;
          refresh();
        }

        function none() {
          touch(lift.id, function (it) {
            it.nums = null;
            it.manual = true;
            it.autoKey = formatNums(readNums(it.text, hint));
          });
          fixBox.hidden = true;
          refresh();
        }

        add(fixBox, [
          el('p', { class: 'k', text: 'Correct the numbers' }),
          el('p', { class: 'small', text: 'One line per weight. Your written update is not changed.' }),
          rows,
          el('div', { class: 'fix-actions' }, [
            el('button', { type: 'button', class: 'chip', text: 'Add a weight', onclick: function () { var f = addRow(null); try { f.focus(); } catch (e) { /* fine */ } } }),
            el('button', { type: 'button', class: 'chip', text: 'Read it again', onclick: reread }),
            el('button', { type: 'button', class: 'chip', text: 'No numbers', onclick: none })
          ]),
          el('button', { type: 'button', class: 'btn primary', text: 'Done', onclick: done })
        ]);
        fixBox.hidden = false;
      }

      /* ----- in-app microphone (only where the browser supports it) ----- */

      mic.addEventListener('click', function () { dictateInto(ta, mic, onText); });

      // A checked lift is dimmed, but never while he is writing in it.
      li.addEventListener('focusin', function (e) {
        if (e.target && (e.target.tagName === 'TEXTAREA' || e.target.type === 'text')) li.classList.add('editing');
      });
      li.addEventListener('focusout', function () { li.classList.remove('editing'); });

      afterMount.push(function () { grow(); refresh(); });
      return li;
    }

    /* ---------- finishing ---------- */

    var finishMsg = el('p', { class: 'notice', role: 'status', hidden: true });
    var saveWarn = el('p', { class: 'warn', role: 'alert', hidden: true, text: 'This browser is not letting the app save. Updates will be lost when you close it. Check that Private Browsing is off.' });
    var discardBtn = el('button', { type: 'button', class: 'btn quiet danger-text', text: 'Discard this workout', hidden: true });

    function flush() {
      // Belt and braces: make sure whatever is in a field right now is saved.
      var fields = appEl.querySelectorAll('textarea.update, input.swap-input');
      Array.prototype.forEach.call(fields, function (f) { f.dispatchEvent(new Event('change')); });
    }

    function finish() {
      flush();
      stopListening();
      var a = Store.active();
      if (!a || a.workoutId !== w.id) {
        finishMsg.textContent = 'Nothing is checked yet, so there is nothing to save.';
        finishMsg.hidden = false;
        return;
      }
      var t = today();
      var missing = w.lifts.filter(function (l) { return !l.optional && !(a.items[l.id] && a.items[l.id].done); }).length;

      function save(date) {
        var saved = Store.addSession(buildSession(w, a, date));
        if (!saved) {
          finishMsg.textContent = 'Could not save this workout. Nothing was lost; try again.';
          finishMsg.hidden = false;
          return;
        }
        Store.saveActive(null);
        notice = 'Saved ' + w.name + ' under ' + fmtDate(date) + '.';
        location.hash = '#/';
      }

      function pickDate() {
        if (a.date && a.date < t) {
          // Started on an earlier day and never finished. Let him file it under the right date.
          openSheet({
            title: 'Which day was this?',
            body: 'This workout was started on ' + fmtDate(a.date) + '.',
            actions: [
              { label: 'Save under ' + fmtDate(a.date), kind: 'primary', fn: function () { save(a.date); } },
              { label: 'Save under today, ' + fmtDate(t), fn: function () { save(t); } },
              { label: 'Cancel' }
            ]
          });
        } else {
          save(t);
        }
      }

      if (missing) {
        openSheet({
          title: missing === 1 ? '1 lift is not checked' : missing + ' lifts are not checked',
          body: 'Finish anyway?',
          actions: [
            { label: 'Finish anyway', kind: 'primary', fn: pickDate },
            { label: 'Keep going' }
          ]
        });
      } else {
        pickDate();
      }
    }

    discardBtn.addEventListener('click', function () {
      openSheet({
        title: 'Discard this workout?',
        body: 'Everything checked and written in it will be deleted. Past sessions are not touched.',
        actions: [
          { label: 'Discard', kind: 'danger', fn: function () { stopListening(); Store.saveActive(null); location.hash = '#/'; } },
          { label: 'Keep it' }
        ]
      });
    });

    /* ---------- put the screen together ---------- */

    var list = el('ol', { class: 'lifts' });
    w.lifts.forEach(function (l) { list.appendChild(liftRow(l)); });

    var sub = [w.tag, w.focus].filter(Boolean).join(' ' + String.fromCharCode(183) + ' ');

    show([
      el('header', { class: 'bar' }, [
        el('a', { class: 'back', href: '#/', text: 'Home', 'aria-label': 'Back to Home. This workout stays open.' }),
        sub ? el('p', { class: 'kicker', text: sub }) : null,
        el('h1', { text: w.name })
      ]),
      saveWarn,
      list,
      finishMsg,
      el('button', { type: 'button', class: 'btn primary big', text: 'Finish workout', onclick: finish }),
      el('a', { class: 'btn', href: '#/', text: 'Home (keeps this workout open)' }),
      discardBtn
    ], 'workout');

    discardBtn.hidden = !Store.active();
    saveWarn.hidden = Store.ok();
    afterMount.forEach(function (fn) { fn(); });
    setMicVisibility();

    // Reopen exactly where he left off after the app was closed.
    if (restoreScroll) {
      var ui = readUi();
      if (ui && ui.w === w.id && ui.y > 0) {
        window.scrollTo(0, ui.y);
        keptScroll = true;
      }
    }

    var queued = false;
    function onScroll() {
      if (queued) return;
      queued = true;
      requestAnimationFrame(function () { queued = false; saveUi(w.id); });
    }
    function onHide() { flush(); saveUi(w.id); }
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', onHide);
    cleanup = function () {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('pagehide', onHide);
      document.removeEventListener('visibilitychange', onHide);
      stopListening();
    };
  }

  /* ---------- in-app microphone: a bonus on top of keyboard dictation ---------- */

  function micIcon() {
    var s = sv('svg', { viewBox: '0 0 24 24', width: 26, height: 26, 'aria-hidden': 'true', focusable: 'false' });
    s.appendChild(sv('rect', { x: 9, y: 3, width: 6, height: 11, rx: 3, fill: 'currentColor' }));
    s.appendChild(sv('path', { d: 'M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round' }));
    return s;
  }

  function speechClass() {
    return window.SpeechRecognition || window.webkitSpeechRecognition || null;
  }

  function micAvailable() {
    return !!speechClass() && !Store.meta().micOff;
  }

  function setMicVisibility() {
    document.documentElement.classList.toggle('no-mic', !micAvailable());
  }

  // The browser's speech engine failed. Hide the button for good and say nothing.
  function micGone() {
    var m = Store.meta();
    Store.saveMeta({ lastExport: m.lastExport, micOff: true });
    setMicVisibility();
  }

  function stopListening() {
    if (!listening) return;
    var l = listening;
    listening = null;
    try { l.rec.onresult = null; l.rec.onerror = null; l.rec.abort(); } catch (e) { /* already stopped */ }
    l.btn.classList.remove('on');
    l.btn.setAttribute('aria-pressed', 'false');
  }

  function dictateInto(field, btn, onText) {
    if (listening) {
      var same = listening.btn === btn;
      var prev = listening;
      // Tapping the lit button ends listening and keeps what was heard.
      try { prev.rec.stop(); } catch (e) { /* already stopped */ }
      if (same) return;
      stopListening();
    }
    var SR = speechClass();
    if (!SR) { micGone(); return; }
    var rec;
    try {
      rec = new SR();
      rec.lang = 'en-US';
      rec.continuous = false;
      rec.interimResults = false;
      rec.maxAlternatives = 1;
    } catch (e) {
      micGone();
      return;
    }
    rec.onresult = function (e) {
      var said = '';
      for (var i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) said += e.results[i][0].transcript;
      }
      said = said.trim();
      if (!said) return;
      var have = field.value.replace(/\s+$/, '');
      field.value = have ? have + ' ' + said : said;
      onText();
    };
    rec.onerror = function (e) {
      var code = e && e.error;
      if (code === 'no-speech' || code === 'aborted') return;
      if (listening && listening.rec === rec) listening = null;
      btn.classList.remove('on');
      btn.setAttribute('aria-pressed', 'false');
      micGone();
    };
    rec.onend = function () {
      btn.classList.remove('on');
      btn.setAttribute('aria-pressed', 'false');
      if (listening && listening.rec === rec) listening = null;
    };
    try {
      rec.start();
      listening = { rec: rec, btn: btn };
      btn.classList.add('on');
      btn.setAttribute('aria-pressed', 'true');
    } catch (e) {
      micGone();
    }
  }

  /* ====================================================================
     3. History
     ==================================================================== */

  function historyTabs(which) {
    return el('div', { class: 'tabs', role: 'tablist', 'aria-label': 'History view' }, [
      el('a', { class: 'tab' + (which === 'lift' ? ' on' : ''), href: '#/history/lift', role: 'tab', 'aria-selected': which === 'lift' ? 'true' : 'false', text: 'By lift' }),
      el('a', { class: 'tab' + (which === 'dates' ? ' on' : ''), href: '#/history/dates', role: 'tab', 'aria-selected': which === 'dates' ? 'true' : 'false', text: 'By date' })
    ]);
  }

  // Lifts in the program, grouped by workout, plus any that were logged and later removed.
  function liftChoices() {
    var groups = WORKOUTS.map(function (w) {
      return { label: w.name, lifts: w.lifts.map(function (l) { return { id: l.id, name: l.name }; }) };
    });
    var retired = {};
    var order = [];
    Store.sessions().forEach(function (s) {
      s.items.forEach(function (it) {
        if (LIFTS[it.liftId] || !hasText(it)) return;
        if (!retired[it.liftId]) order.push(it.liftId);
        retired[it.liftId] = it.name;
      });
    });
    if (order.length) {
      groups.push({ label: 'No longer in the program', lifts: order.map(function (id) { return { id: id, name: retired[id] }; }) });
    }
    return groups;
  }

  function viewHistoryLift(wanted) {
    var groups = liftChoices();
    var known = {};
    var firstWithUpdates = '';
    var first = '';
    groups.forEach(function (g) {
      g.lifts.forEach(function (l) {
        known[l.id] = l.name;
        if (!first) first = l.id;
        if (!firstWithUpdates && updatesFor(l.id).length) firstWithUpdates = l.id;
      });
    });
    var liftId = wanted && known[wanted] ? wanted : (historyLift && known[historyLift] ? historyLift : (firstWithUpdates || first));
    historyLift = liftId;

    var select = el('select', { id: 'lift-pick', class: 'pick' });
    groups.forEach(function (g) {
      var og = el('optgroup', { label: g.label });
      g.lifts.forEach(function (l) {
        var o = el('option', { value: l.id, text: l.name });
        if (l.id === liftId) o.selected = true;
        og.appendChild(o);
      });
      select.appendChild(og);
    });
    select.addEventListener('change', function () {
      historyLift = select.value;
      history.replaceState(null, '', '#/history/lift/' + encodeURIComponent(select.value));
      route();
    });

    var entries = updatesFor(liftId);
    var kids = [
      topBar('History'),
      historyTabs('lift'),
      el('label', { class: 'k', for: 'lift-pick', text: 'Lift' }),
      select
    ];

    if (!entries.length) {
      kids.push(el('p', { class: 'empty', text: 'No updates yet for this lift.' }));
    } else {
      var points = [];
      for (var i = entries.length - 1; i >= 0; i--) {
        if (!entries[i].item.nums) continue;
        var st = statsOf(entries[i].item.nums);
        if (!st.sets) continue;
        points.push({ date: entries[i].session.date, top: st.topWeight, reps: st.totalReps });
      }
      if (points.length) {
        var chartHost = el('section', { class: 'charts', 'aria-label': 'Progress charts' });
        kids.push(chartHost);
        kids.push(el('p', { class: 'small', text: points.length === entries.length
          ? 'Charted: all ' + plural(entries.length, 'update', 'updates') + '.'
          : 'Charted: ' + points.length + ' of ' + plural(entries.length, 'update', 'updates') + ', the ones with numbers.' }));
        redrawCharts = function () { buildCharts(chartHost, points); };
      }

      var ul = el('ul', { class: 'entries' });
      entries.forEach(function (e) {
        var readLine = formatNums(e.item.nums);
        var prev = e.item.nums ? lastNumbers(liftId, e.index) : null;
        var vs = prev ? versus(e.item.nums, prev.item.nums, 'the session before') : '';
        ul.appendChild(el('li', { class: 'entry' }, [
          el('p', { class: 'entry-date', text: fmtDate(e.session.date) }),
          el('p', { class: 'entry-text', text: e.item.text }),
          readLine ? el('p', { class: 'readas-text', text: 'Read as: ' + readLine }) : null,
          e.item.swap ? el('p', { class: 'small', text: 'Used: ' + e.item.swap }) : null,
          vs ? el('p', { class: 'vs', text: capFirst(vs) + '.' }) : null
        ]));
      });
      kids.push(el('h2', { class: 'section', text: plural(entries.length, 'update', 'updates') }));
      kids.push(ul);
    }

    kids.push(bottomBack('#/', 'Home'));
    show(kids, 'history docked');
    if (redrawCharts) redrawCharts();
  }

  function viewHistoryDates() {
    var list = Store.sessions();
    var kids = [topBar('History'), historyTabs('dates')];
    if (!list.length) {
      kids.push(el('p', { class: 'empty', text: 'No sessions yet. Finish a workout and it shows up here.' }));
    } else {
      var ul = el('ul', { class: 'rows' });
      for (var i = list.length - 1; i >= 0; i--) {
        var s = list[i];
        var done = s.items.filter(function (it) { return it.done; }).length;
        ul.appendChild(el('li', null, [
          el('a', { class: 'row', href: '#/history/session/' + s.id }, [
            el('span', { class: 'row-main', text: fmtDate(s.date) }),
            el('span', { class: 'row-sub', text: s.name + ', ' + done + ' of ' + s.items.length + ' checked' })
          ])
        ]));
      }
      kids.push(ul);
    }
    kids.push(bottomBack('#/', 'Home'));
    show(kids, 'history docked');
  }

  function viewSession(id) {
    var s = Store.sessionById(Number(id));
    if (!s) { history.replaceState(null, '', '#/history/dates'); viewHistoryDates(); return; }
    var index = Store.sessions().indexOf(s);

    var compare = [];
    var ul = el('ul', { class: 'entries' });
    s.items.forEach(function (it) {
      var readLine = hasText(it) ? formatNums(it.nums) : '';
      if (hasText(it) && it.nums) {
        var prev = lastNumbers(it.liftId, index);
        var vs = prev ? versus(it.nums, prev.item.nums, 'last session') : '';
        if (vs) compare.push(it.name + ': ' + vs);
      }
      ul.appendChild(el('li', { class: 'entry past' + (it.done ? ' was-done' : '') }, [
        el('span', { class: 'mark', 'aria-hidden': 'true' }),
        el('div', { class: 'past-body' }, [
          it.optional ? el('span', { class: 'opt', text: it.optional }) : null,
          el('p', { class: 'entry-name' }, [it.name, el('span', { class: 'sr', text: it.done ? ', checked' : ', not checked' })]),
          it.target ? el('p', { class: 'small', text: it.target }) : null,
          it.swap ? el('p', { class: 'small', text: 'Used: ' + it.swap + (it.machine ? ' instead of ' + it.machine : '') }) : null,
          hasText(it) ? el('p', { class: 'entry-text', text: it.text }) : null,
          readLine ? el('p', { class: 'readas-text', text: 'Read as: ' + readLine }) : null
        ])
      ]));
    });

    var kids = [topBar(fmtDate(s.date), s.name)];
    if (compare.length) {
      kids.push(el('h2', { class: 'section', text: 'Vs last time' }));
      kids.push(el('ul', { class: 'compare' }, compare.map(function (line) { return el('li', { text: line }); })));
    }
    kids.push(el('h2', { class: 'section', text: 'Checklist' }));
    kids.push(ul);
    kids.push(el('button', {
      type: 'button',
      class: 'btn quiet danger-text',
      text: 'Delete this session',
      onclick: function () {
        openSheet({
          title: 'Delete this session?',
          body: s.name + ' on ' + fmtDate(s.date) + ' will be removed from your history. This cannot be undone.',
          actions: [
            { label: 'Delete', kind: 'danger', fn: function () { Store.deleteSession(s.id); location.hash = '#/history/dates'; } },
            { label: 'Keep it' }
          ]
        });
      }
    }));
    kids.push(bottomBack('#/history/dates', 'Back to History'));
    show(kids, 'history docked');
  }

  /* ---------- the progress charts: top weight and total reps, one small chart each ---------- */

  function niceScale(lo, hi, wholeNumbers) {
    if (lo === hi) {
      var padBy = Math.max(1, Math.abs(lo) * 0.05);
      lo -= padBy;
      hi += padBy;
    }
    var raw = (hi - lo) / 3;
    var mag = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10));
    if (wholeNumbers && mag < 1) mag = 1;
    var n = raw / mag;
    var step = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * mag;
    var min = Math.floor(lo / step) * step;
    var max = Math.ceil(hi / step) * step;
    if (min < 0) min = 0;
    var ticks = [];
    for (var v = min; v <= max + step / 2; v += step) ticks.push(Math.round(v * 100) / 100);
    return { min: min, max: max, ticks: ticks };
  }

  function buildCharts(host, points) {
    host.textContent = '';
    var n = points.length;
    var sel = n - 1;
    var series = [];
    if (points.some(function (p) { return p.top != null; })) {
      series.push({ key: 'top', title: 'Top weight', unit: ' lb', whole: false });
    }
    series.push({ key: 'reps', title: 'Total reps', unit: '', whole: true });

    var dateLine = el('p', { class: 'chart-date', 'aria-live': 'polite' });
    host.appendChild(dateLine);

    var boxes = series.map(function (s) {
      var value = el('span', { class: 'chart-value' });
      var plot = el('div', { class: 'chart-plot', tabindex: '0', role: 'group', 'aria-label': s.title + ' per session. Use the left and right arrow keys to move between sessions.' });
      host.appendChild(el('div', { class: 'chart' }, [
        el('div', { class: 'chart-head' }, [
          el('span', { class: 'chart-key ' + s.key, 'aria-hidden': 'true' }),
          el('span', { class: 'chart-title', text: s.title }),
          value
        ]),
        plot
      ]));
      var box = { s: s, value: value, plot: plot, geom: null };

      function pick(e) {
        if (!box.geom || n < 2) return;
        var rect = plot.getBoundingClientRect();
        var px = e.clientX - rect.left;
        var i = Math.round((px - box.geom.left) / box.geom.span * (n - 1));
        select(Math.max(0, Math.min(n - 1, i)));
      }
      plot.addEventListener('pointerdown', pick);
      plot.addEventListener('pointermove', pick);
      plot.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowLeft') { e.preventDefault(); select(Math.max(0, sel - 1)); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); select(Math.min(n - 1, sel + 1)); }
      });
      return box;
    });

    function select(i) {
      if (i === sel) return;
      sel = i;
      draw();
    }

    function draw() {
      dateLine.textContent = fmtDate(points[sel].date) + (sel === n - 1 ? ' (latest)' : '');
      boxes.forEach(function (b) {
        var v = points[sel][b.s.key];
        b.value.textContent = v == null ? 'no weight' : fmtNum(v) + b.s.unit;
        b.geom = drawPlot(b.plot, points, b.s, sel);
      });
    }
    draw();
  }

  function drawPlot(plot, points, s, sel) {
    var n = points.length;
    var W = Math.max(240, Math.floor(plot.clientWidth || 320));
    var H = 150;
    var m = { l: 48, r: 16, t: 12, b: 28 };
    var pw = W - m.l - m.r;
    var ph = H - m.t - m.b;

    var vals = [];
    points.forEach(function (p) { if (p[s.key] != null) vals.push(p[s.key]); });
    var sc = niceScale(Math.min.apply(null, vals), Math.max.apply(null, vals), s.whole);

    function x(i) { return n === 1 ? m.l + pw / 2 : m.l + pw * i / (n - 1); }
    function y(v) { return m.t + ph * (1 - (v - sc.min) / (sc.max - sc.min)); }

    var svg = sv('svg', {
      width: W,
      height: H,
      viewBox: '0 0 ' + W + ' ' + H,
      role: 'img',
      'aria-label': s.title + ', ' + plural(vals.length, 'session', 'sessions') + '. From ' + fmtNum(vals[0]) + s.unit + ' to ' + fmtNum(vals[vals.length - 1]) + s.unit + '.'
    });

    sc.ticks.forEach(function (t) {
      svg.appendChild(sv('line', { x1: m.l, x2: W - m.r, y1: y(t), y2: y(t), class: 'grid' }));
      svg.appendChild(sv('text', { x: m.l - 8, y: y(t) + 5, class: 'tick', 'text-anchor': 'end' }, fmtNum(t)));
    });

    if (n > 1) svg.appendChild(sv('line', { x1: x(sel), x2: x(sel), y1: m.t, y2: m.t + ph, class: 'cross' }));

    var d = '';
    points.forEach(function (p, i) {
      if (p[s.key] == null) return;
      d += (d ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(p[s.key]).toFixed(1);
    });
    if (vals.length > 1) svg.appendChild(sv('path', { d: d, class: 'line ' + s.key }));

    points.forEach(function (p, i) {
      if (p[s.key] == null) return;
      var isSel = i === sel;
      if (n > 16 && !isSel && i !== n - 1) return;   // long histories: keep only the end dot
      svg.appendChild(sv('circle', { cx: x(i).toFixed(1), cy: y(p[s.key]).toFixed(1), r: isSel ? 6 : 4, class: 'dot ' + s.key }));
    });

    if (n === 1) {
      svg.appendChild(sv('text', { x: x(0), y: H - 8, class: 'tick', 'text-anchor': 'middle' }, fmtShort(points[0].date)));
    } else {
      svg.appendChild(sv('text', { x: m.l, y: H - 8, class: 'tick', 'text-anchor': 'start' }, fmtShort(points[0].date)));
      svg.appendChild(sv('text', { x: W - m.r, y: H - 8, class: 'tick', 'text-anchor': 'end' }, fmtShort(points[n - 1].date)));
    }

    plot.textContent = '';
    plot.appendChild(svg);
    return { left: m.l, span: pw };
  }

  /* ====================================================================
     4. How to run it
     ==================================================================== */

  function viewHow() {
    var rules = Array.isArray(PROGRAM.rules) ? PROGRAM.rules : [];
    var kids = [topBar('How to run it')];
    rules.forEach(function (r) {
      if (!r) return;
      kids.push(el('section', { class: 'rule' }, [
        r.title ? el('h2', { text: String(r.title) }) : null,
        r.text ? el('p', { text: String(r.text) }) : null,
        Array.isArray(r.list) ? el('ul', null, r.list.map(function (line) { return el('li', { text: String(line) }); })) : null
      ]));
    });
    kids.push(bottomBack('#/', 'Home'));
    show(kids, 'how docked');
  }

  /* ====================================================================
     5. Settings
     ==================================================================== */

  function viewSettings() {
    var status = el('p', { class: 'notice', role: 'status', hidden: true });
    function say(msg) { status.textContent = msg; status.hidden = !msg; }

    var lastLine = el('p', { class: 'small' });
    var countLine = el('p', { class: 'small' });
    function drawFacts() {
      var m = Store.meta();
      lastLine.textContent = m.lastExport ? 'Last export from this phone: ' + fmtDate(m.lastExport) + '.' : 'No export made from this phone yet.';
      var count = Store.sessions().length;
      countLine.textContent = plural(count, 'session', 'sessions') + ' saved on this phone' + (Store.active() ? ', plus one workout in progress.' : '.');
    }

    /* ----- export ----- */

    function download(json, name) {
      if (lastDownloadUrl) { try { URL.revokeObjectURL(lastDownloadUrl); } catch (e) { /* fine */ } }
      lastDownloadUrl = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
      var a = el('a', { href: lastDownloadUrl, download: name, class: 'sr' });
      document.body.appendChild(a);
      a.click();
      a.remove();
    }

    function doExport() {
      var t = today();
      var json = JSON.stringify(Store.exportObject(t), null, 2);
      var name = 'ap-gains-backup-' + t + '.json';

      function finished() {
        var m = Store.meta();
        Store.saveMeta({ lastExport: t, micOff: m.micOff });
        drawFacts();
        say('Backup made: ' + name + '. Keep it somewhere off this phone, like iCloud Drive or email.');
      }

      var file = null;
      try { file = new File([json], name, { type: 'application/json' }); } catch (e) { file = null; }
      var touchDevice = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
      var canShareFile = false;
      try { canShareFile = !!(file && touchDevice && navigator.canShare && navigator.canShare({ files: [file] })); } catch (e) { canShareFile = false; }

      if (canShareFile) {
        // On the phone this opens the share sheet: Save to Files, AirDrop, Mail.
        navigator.share({ files: [file], title: 'AP Gains backup' }).then(finished, function (err) {
          if (err && err.name === 'AbortError') return;   // he closed the share sheet
          download(json, name);
          finished();
        });
      } else {
        download(json, name);
        finished();
      }
    }

    /* ----- import ----- */

    var fileIn = el('input', { type: 'file', id: 'import-file', class: 'sr', accept: 'application/json,.json' });
    fileIn.addEventListener('change', function () {
      var f = fileIn.files && fileIn.files[0];
      fileIn.value = '';
      if (!f) return;
      var reader = new FileReader();
      reader.onerror = function () { say('Could not open that file.'); };
      reader.onload = function () {
        var obj = null;
        try { obj = JSON.parse(String(reader.result)); } catch (e) { obj = null; }
        var info = Store.inspect(obj);
        if (!info.ok) { say('That file is not an AP Gains backup.'); return; }
        openSheet({
          title: 'Replace what is on this phone?',
          body: 'The backup has ' + plural(info.sessions, 'session', 'sessions')
            + (info.exportedOn ? ', exported ' + fmtDate(info.exportedOn) : '')
            + '. It replaces everything saved here now.',
          actions: [
            { label: 'Replace with the backup', kind: 'primary', fn: function () {
              var res = Store.importObject(obj);
              drawFacts();
              if (!res.ok) { say('That file is not an AP Gains backup.'); return; }
              say('Backup restored: ' + plural(res.sessions, 'session', 'sessions') + '.'
                + (res.skipped ? ' ' + plural(res.skipped, 'entry', 'entries') + ' could not be read and ' + (res.skipped === 1 ? 'was' : 'were') + ' skipped.' : '')
                + (res.saved === false ? ' Warning: this browser did not let the app save it.' : ''));
            } },
            { label: 'Cancel' }
          ]
        });
      };
      reader.readAsText(f);
    });

    /* ----- update ----- */

    function doUpdate() {
      if (!('serviceWorker' in navigator) || !navigator.serviceWorker.controller) {
        location.reload();
        return;
      }
      if (navigator.onLine === false) { say('No connection. Try again when you have signal.'); return; }
      say('Checking.');
      var chan = new MessageChannel();
      chan.port1.onmessage = function (e) {
        if (e.data && e.data.ok) location.reload();
        else say('Could not reach the app files. Try again when you have signal.');
      };
      navigator.serviceWorker.controller.postMessage({ type: 'refresh' }, [chan.port2]);
    }

    /* ----- reset ----- */

    function doReset() {
      openSheet({
        title: 'Delete everything on this phone?',
        body: 'Every session and update will be erased. This cannot be undone. Export a backup first if you want to keep anything.',
        actions: [
          { label: 'Delete everything', kind: 'danger', fn: function () {
            Store.reset();
            try { localStorage.removeItem(UI_KEY); } catch (e) { /* fine */ }
            drawFacts();
            say('Everything on this phone was deleted.');
          } },
          { label: 'Cancel' }
        ]
      });
    }

    drawFacts();
    show([
      topBar('Settings'),
      storageWarning(),
      status,
      el('section', { class: 'rule' }, [
        el('h2', { text: 'Backup' }),
        el('p', { text: 'Your updates are saved only on this phone. Export is the only backup. Do it often, and before you change phones.' }),
        el('button', { type: 'button', class: 'btn primary big', text: 'Export backup', onclick: doExport }),
        lastLine,
        el('label', { class: 'btn', for: 'import-file', text: 'Import backup', role: 'button', tabindex: '0', onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileIn.click(); } } }),
        fileIn,
        el('p', { class: 'small', text: 'Import replaces everything on this phone with the contents of a backup file.' }),
        countLine
      ]),
      el('section', { class: 'rule' }, [
        el('h2', { text: 'Units' }),
        el('p', { text: 'Pounds (lb). Fixed.' })
      ]),
      el('section', { class: 'rule' }, [
        el('h2', { text: 'App' }),
        el('p', { text: 'Works offline. With signal, this fetches the newest version of the app. Your data is not touched.' }),
        el('button', { type: 'button', class: 'btn', text: 'Check for update', onclick: doUpdate })
      ]),
      el('section', { class: 'rule' }, [
        el('h2', { text: 'Reset' }),
        el('button', { type: 'button', class: 'btn danger', text: 'Reset data', onclick: doReset })
      ]),
      bottomBack('#/', 'Home')
    ], 'settings docked');
  }

  /* ====================================================================
     If program.js has a mistake in it
     ==================================================================== */

  function viewBroken() {
    show([
      topBar('AP Gains'),
      el('section', { class: 'rule' }, [
        el('h2', { text: 'The program file could not be read' }),
        el('p', { text: 'program.js has a mistake in it, most often a missing comma or quote from the last edit. Undo the last change to that file and reload.' }),
        el('p', { text: 'Your saved history is safe. It is stored separately.' })
      ])
    ], 'how');
  }

  /* ====================================================================
     Getting around
     ==================================================================== */

  function route() {
    closeSheet();
    if (cleanup) { cleanup(); cleanup = null; }
    redrawCharts = null;
    keptScroll = false;

    var raw = location.hash.replace(/^#\/?/, '');
    var seg = raw.split('/').map(function (p) {
      try { return decodeURIComponent(p); } catch (e) { return p; }
    });

    if (seg[0] === 'workout') viewWorkout(seg[1]);
    else if (seg[0] === 'history') {
      if (seg[1] === 'dates') viewHistoryDates();
      else if (seg[1] === 'session') viewSession(seg[2]);
      else viewHistoryLift(seg[2]);
    }
    else if (seg[0] === 'how') viewHow();
    else if (seg[0] === 'settings') viewSettings();
    else viewHome();

    restoreScroll = false;
    if (!keptScroll) window.scrollTo(0, 0);
  }

  function start() {
    if (!Store) { appEl.textContent = 'The app files did not load. Reload the page.'; return; }
    if (!loadProgram()) { viewBroken(); return; }

    try { if ('scrollRestoration' in history) history.scrollRestoration = 'manual'; } catch (e) { /* fine */ }

    // A workout in progress that no longer exists in the program cannot be shown.
    var a = Store.active();
    if (a && !workoutById(a.workoutId)) { Store.saveActive(null); a = null; }

    // Opening the app mid-workout goes straight back to it. Otherwise it opens on Home.
    var h = location.hash;
    if (a && (h === '' || h === '#' || h === '#/')) {
      history.replaceState(null, '', '#/workout/' + encodeURIComponent(a.workoutId));
    }
    restoreScroll = true;

    window.addEventListener('hashchange', route);
    window.addEventListener('resize', function () { if (redrawCharts) redrawCharts(); });
    route();

    if ('serviceWorker' in navigator) {
      // Makes the app work with no signal after the first load.
      navigator.serviceWorker.register('sw.js').catch(function () { /* still works online */ });
    }
    try {
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {});
    } catch (e) { /* optional */ }
  }

  start();
})();
