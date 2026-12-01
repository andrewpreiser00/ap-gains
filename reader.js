/*
  AP Gains: the number reader.

  Reads weights and reps out of a free-text update such as
  "185 for 8, 8, 7, 6, 5, felt strong, seat 4" so progress can be charted.
  Rule-based only: no network, no AI service. The written update is never
  changed; this only produces the "Read as" line.

  Guiding rule: a wrong reading is worse than no reading. When a text is
  unclear the reader returns nothing.

  Reader.read(text, hint)  -> null or { sets: [ { w: pounds or null, r: reps } ] }
  Reader.format(nums)      -> "185 lb, 8 / 8 / 7 / 6 / 5"
  Reader.groups(nums)      -> [ { w, reps: [..] } ]
  Reader.fromGroups(list)  -> nums or null
  Reader.stats(nums)       -> { topWeight, totalReps, sets }
  Reader.clean(nums)       -> a checked copy, or null
*/
(function (root) {
  'use strict';

  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function words(list) { var o = {}; list.split(' ').forEach(function (w) { o[w] = 1; }); return o; }

  var UNITS = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
  var TENS = { twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };

  var CONN = words('for x by times');            // weight, then reps
  var AT = words('at with');                     // reps, then weight
  var WUNIT = words('lb lbs pound pounds');
  var KG = words('kg kgs kilo kilos kilogram kilograms');
  var REPW = words('rep reps');
  var SETW = words('set sets');
  var FILL = words('and then');                  // words allowed inside a list of reps
  var BODY = words('bodyweight bw');

  // A number right after one of these is a setting, not a set.
  var NOISE_BEFORE = words('seat pin hole notch setting settings position level slot peg height machine station rack number no rpe rir set week day round size angle incline decline stack hook stop');
  var NOISE_GAP = words('at on is was to of');
  // A number right before one of these is not a weight or a rep count.
  var NOISE_AFTER = words('degrees degree deg percent plates plate people guys inch inches warm warmup min mins minute minutes sec secs seconds hours weeks days');
  var DELTA = words('added add adding up plus extra increased increase down minus less bumped another dropped');
  var MONTHS = words('jan january feb february mar march apr april may jun june jul july aug august sep sept september oct october nov november dec december');
  var DATE_LEAD = words('on since from as like of date');
  var RATING = words('felt feel feels rpe effort difficulty pain like rate rated');

  function repOk(v) { return typeof v === 'number' && v === Math.floor(v) && v >= 1 && v <= 100; }
  function weightOk(v) { return typeof v === 'number' && isFinite(v) && v > 0 && v <= 2000; }
  function countOk(v) { return typeof v === 'number' && v === Math.floor(v) && v >= 1 && v <= 20; }

  /* ------------------------------------------------------------------
     Step 1: break the text into numbers, words and separators
     ------------------------------------------------------------------ */

  // Long dashes, built from character codes so this file stays plain text.
  var DASHES = new RegExp('[' + String.fromCharCode(0x2012, 0x2013, 0x2014) + ']', 'g');
  var MULTIPLY = new RegExp('[' + String.fromCharCode(0xd7) + '*]', 'g');
  var DEGREE = new RegExp(String.fromCharCode(0xb0), 'g');

  function tokenize(text) {
    var s = String(text).toLowerCase();
    if (s.length > 2000) s = s.slice(0, 2000);
    s = s.replace(MULTIPLY, ' x ')
      .replace(/@/g, ' at ')
      .replace(/%/g, ' percent ')
      .replace(DEGREE, ' degrees ')
      .replace(DASHES, ' - ')
      .replace(/(\d)\s*#/g, '$1 lb ')
      .replace(/#/g, ' number ')
      .replace(/(\d)\s*x\s*(?=\d)/g, '$1 x ')       // 185x8x5
      .replace(/([a-z])-(?=[a-z])/g, '$1 ');        // eighty-five, warm-up

    var out = [];
    var re = /(\d+(?:\.\d+)?)(st|nd|rd|th)?(?![a-z0-9])|(\d+(?:\.\d+)?)|([a-z']+)|([,;:\/\n.\-=])/g;
    var m;
    while ((m = re.exec(s))) {
      var numText = m[1] || m[3];
      if (numText) {
        var v = parseFloat(numText);
        var plain = numText.indexOf('.') < 0;
        out.push({
          k: 'n',
          v: v,
          dig: plain ? numText : '',
          ord: !!m[2],
          bad: !isFinite(v) || numText.replace('.', '').length > 7,
          ig: false
        });
      } else if (m[4]) {
        out.push({ k: 'w', v: m[4] });
      } else if (m[5]) {
        out.push({ k: 's', v: m[5] });
      }
    }
    return foldNumberWords(out);
  }

  // Turns "one eighty five" into 185 and "eight" into 8.
  function foldNumberWords(T) {
    var out = [];
    var i = 0;
    function w(k) { return T[k] && T[k].k === 'w' ? T[k].v : ''; }
    function unit9(x) { return has(UNITS, x) && UNITS[x] >= 1 && UNITS[x] <= 9; }
    function teen(x) { return has(UNITS, x) && UNITS[x] >= 10; }
    function tens(x) { return has(TENS, x); }

    while (i < T.length) {
      var a = w(i);
      var v = null;
      var parts = null;
      var j = i;

      if ((unit9(a) || a === 'a') && w(i + 1) === 'hundred') {
        v = (a === 'a' ? 1 : UNITS[a]) * 100;
        j = i + 2;
      } else if (a === 'hundred') {
        v = 100;
        j = i + 1;
      }
      if (v !== null) {
        // "one hundred and eighty five"
        if (w(j) === 'and' && (tens(w(j + 1)) || has(UNITS, w(j + 1)))) j++;
        if (tens(w(j))) {
          v += TENS[w(j)]; j++;
          if (unit9(w(j))) { v += UNITS[w(j)]; j++; }
        } else if (has(UNITS, w(j)) && UNITS[w(j)] > 0) {
          v += UNITS[w(j)]; j++;
        }
      } else if (unit9(a) && tens(w(i + 1))) {
        // "one eighty five", "two twenty five"
        v = UNITS[a] * 100 + TENS[w(i + 1)];
        j = i + 2;
        if (unit9(w(j))) { v += UNITS[w(j)]; j++; }
      } else if (unit9(a) && teen(w(i + 1))) {
        // "one fifteen" is 115, but after a weight it may be two rep counts
        v = UNITS[a] * 100 + UNITS[w(i + 1)];
        parts = [UNITS[a], UNITS[w(i + 1)]];
        j = i + 2;
      } else if (unit9(a) && w(i + 1) === 'oh' && unit9(w(i + 2))) {
        v = UNITS[a] * 100 + UNITS[w(i + 2)];
        j = i + 3;
      } else if (tens(a)) {
        v = TENS[a];
        j = i + 1;
        if (unit9(w(j))) { v += UNITS[w(j)]; j++; }
      } else if (has(UNITS, a)) {
        v = UNITS[a];
        j = i + 1;
      }

      if (v === null) {
        out.push(T[i]);
        i++;
        continue;
      }
      if (w(j) === 'point' && has(UNITS, w(j + 1)) && UNITS[w(j + 1)] <= 9) {
        v += UNITS[w(j + 1)] / 10;
        parts = null;
        j += 2;
      } else if (w(j) === 'and' && w(j + 1) === 'a' && w(j + 2) === 'half') {
        v += 0.5;
        parts = null;
        j += 3;
      }
      out.push({ k: 'n', v: v, dig: '', ord: false, bad: false, ig: false, parts: parts });
      i = j;
    }
    return out;
  }

  /* ------------------------------------------------------------------
     Step 2: set aside numbers that are clearly not weights or reps
     ------------------------------------------------------------------ */

  // Returns false when the text states kilograms (units are fixed to pounds).
  function markNoise(T) {
    function isW(k, set) { return !!T[k] && T[k].k === 'w' && has(set, T[k].v); }
    function isWord(k, word) { return !!T[k] && T[k].k === 'w' && T[k].v === word; }
    function isSep(k, chars) { return !!T[k] && T[k].k === 's' && chars.indexOf(T[k].v) >= 0; }
    function isNum(k) { return !!T[k] && T[k].k === 'n'; }
    function startsWeight(k) {
      var n = k + 1;
      if (isW(n, WUNIT)) n++;
      return isW(n, CONN);
    }

    for (var i = 0; i < T.length; i++) {
      var t = T[i];
      if (t.k !== 'n') continue;
      if (isW(i + 1, KG)) return false;
      if (t.ord || t.bad) { t.ig = true; continue; }
      if (t.dig && t.dig.length === 4 && t.v >= 1990 && t.v <= 2100) { t.ig = true; continue; }   // a year

      // "seat 4", "seat at 4", "pin: 6"
      if (t.v <= 45) {
        if (isW(i - 1, NOISE_BEFORE)) t.ig = true;
        else if (isW(i - 2, NOISE_BEFORE) && (isW(i - 1, NOISE_GAP) || isSep(i - 1, ':-='))) t.ig = true;
      }
      // "30 degrees", "2 plates", "2 warm up sets"
      if (isW(i + 1, NOISE_AFTER)) t.ig = true;
      // "added 5 pounds", "up 10"  (but "up to 190 for 8" is a weight)
      if (isW(i - 1, DELTA) && !startsWeight(i)) t.ig = true;
      // "from 185 to 190 for 7": the 185 is where he came from
      if (isWord(i - 1, 'from')) t.ig = true;
      // "Nov 24"
      if (isW(i - 1, MONTHS)) t.ig = true;
    }

    for (var k = 0; k < T.length; k++) {
      if (!isNum(k)) continue;
      // "7 out of 10"
      if (isWord(k + 1, 'out') && isWord(k + 2, 'of') && isNum(k + 3)) { T[k].ig = true; T[k + 3].ig = true; }
      // "6 to 8": a range that restates the target
      if (isWord(k + 1, 'to') && isNum(k + 2) && T[k].v < T[k + 2].v) {
        T[k].ig = true;
        if (!startsWeight(k + 2)) T[k + 2].ig = true;
      }
      // "6-8"
      if (isSep(k + 1, '-') && isNum(k + 2) && T[k].v < T[k + 2].v && T[k + 2].v <= 30) { T[k].ig = true; T[k + 2].ig = true; }
      if (isSep(k + 1, '/') && isNum(k + 2)) {
        // "same as 11/24": a date
        if (isW(k - 1, DATE_LEAD)) {
          T[k].ig = true; T[k + 2].ig = true;
          if (isSep(k + 3, '/') && isNum(k + 4)) T[k + 4].ig = true;
        }
        // "felt like a 7/10": a rating
        if (T[k + 2].v === 10 && T[k].v <= 10 && !isSep(k + 3, '/') && !isSep(k - 1, '/')) {
          for (var b = k - 1; b >= 0 && b >= k - 4; b--) {
            if (isW(b, RATING)) { T[k].ig = true; T[k + 2].ig = true; break; }
          }
        }
      }
    }
    return true;
  }

  /* ------------------------------------------------------------------
     Splitting run-together dictated digits: "88765" -> 8, 8, 7, 6, 5
     ------------------------------------------------------------------ */

  function splitDigits(d, hint) {
    var minSingle = hint ? 1 : 3;
    var maxDouble = hint ? Math.max(30, hint.repsMax + 5) : 30;
    var found = [];
    (function walk(pos, acc) {
      if (found.length > 400) return;
      if (pos === d.length) { if (acc.length >= 2) found.push(acc.slice()); return; }
      var one = +d.charAt(pos);
      if (one >= minSingle) { acc.push(one); walk(pos + 1, acc); acc.pop(); }
      if (pos + 1 < d.length && d.charAt(pos) !== '0') {
        var two = +d.substr(pos, 2);
        if (two >= 10 && two <= maxDouble) { acc.push(two); walk(pos + 2, acc); acc.pop(); }
      }
    })(0, []);
    if (!found.length) return null;
    if (found.length === 1) return found[0];
    if (!hint) return null;
    // Several ways to split: keep the one that best fits the programmed target, if one clearly does.
    var best = null, bestScore = Infinity, tie = false;
    found.forEach(function (parts) {
      var score = parts.length === hint.sets ? 0 : 5;
      parts.forEach(function (r) {
        if (r < hint.repsMin - 3) score += hint.repsMin - 3 - r;
        if (r > hint.repsMax + 3) score += r - hint.repsMax - 3;
      });
      if (score < bestScore) { best = parts; bestScore = score; tie = false; }
      else if (score === bestScore) tie = true;
    });
    return tie ? null : best;
  }

  /* ------------------------------------------------------------------
     Step 3: read weights and reps from what is left
     ------------------------------------------------------------------ */

  function parse(T, hint) {
    var out = [];
    var looseCount = null;    // a stray "3 sets"
    var pendingW = null;      // "185 lbs, 5 sets of 8"

    function isN(k) { return !!T[k] && T[k].k === 'n' && !T[k].ig; }
    function isW(k, set) { return !!T[k] && T[k].k === 'w' && has(set, T[k].v); }
    function isWord(k, word) { return !!T[k] && T[k].k === 'w' && T[k].v === word; }
    function isSep(k, chars) { return !!T[k] && T[k].k === 's' && chars.indexOf(T[k].v) >= 0; }
    function weightStart(k) { return isN(k) && (isW(k + 1, CONN) || isW(k + 1, WUNIT)); }
    function push(w, reps) { reps.forEach(function (r) { out.push({ w: w, r: r }); }); }
    function repeat(w, r, s) { for (var n = 0; n < s; n++) out.push({ w: w, r: r }); }

    // The rep count(s) held by one number, or null if it cannot be a rep count.
    function repValues(k, maySplit) {
      var t = T[k];
      if (t.v !== Math.floor(t.v)) return null;
      var usual = hint ? Math.max(hint.repsMax + 15, 30) : 50;
      if (t.v >= 1 && t.v <= usual) return [t.v];
      if (t.parts && t.parts.every(repOk)) return t.parts.slice();
      if (maySplit && t.dig && t.dig.length >= 2 && t.dig.length <= 12) {
        var sp = splitDigits(t.dig, hint);
        if (sp) return sp;
      }
      return repOk(t.v) ? [t.v] : null;
    }

    // Reads "8, 8, 7 and 6" starting at k. anchored = it follows a weight.
    function readList(k, anchored) {
      var start = k, reps = [], marker = false, end = k;
      while (k < T.length && isN(k)) {
        if (reps.length && weightStart(k)) break;     // a new weight begins here
        if (isW(k + 1, SETW)) break;                   // "5 sets" is a count
        var vals = repValues(k, anchored && k === start);
        if (!vals) break;
        reps = reps.concat(vals);
        k++;
        if (isW(k, REPW)) { marker = true; k++; }
        end = k;
        while (k < T.length && (isSep(k, ',;/.\n-') || isW(k, FILL))) k++;
      }
      return { reps: reps, end: end, marker: marker };
    }

    // "5 sets of 8 [reps] [at 185 [lb]]"
    function setsOf(k) {
      if (!(isN(k) && isW(k + 1, SETW) && isWord(k + 2, 'of') && isN(k + 3))) return null;
      var s = T[k].v, r = T[k + 3].v;
      if (!countOk(s) || !repOk(r)) return null;
      var e = k + 4, w = null;
      if (isW(e, REPW)) e++;
      if (isW(e, AT) && isN(e + 1) && weightOk(T[e + 1].v)) {
        w = T[e + 1].v;
        e += 2;
        if (isW(e, WUNIT)) e++;
      }
      return { s: s, r: r, w: w, end: e };
    }

    // A bare list like "12, 10, 9" only counts when it looks like rep counts.
    function plausibleBare(reps) {
      var max = Math.max.apply(null, reps), min = Math.min.apply(null, reps);
      if (max > 30) return false;
      if (hint) { if (max > hint.repsMax + 6) return false; }
      else if (max / min > 2.5) return false;
      if (reps.length >= 3) {
        // "20 12 12 10" is probably a 20 lb weight and three sets. Too unclear to read.
        var rest = reps.slice(1);
        var rMax = Math.max.apply(null, rest), rMin = Math.min.apply(null, rest);
        if (reps[0] > rMax && reps[0] >= 1.5 * reps[1] && rMax / rMin <= 1.5) return false;
      }
      return true;
    }

    var i = 0;
    while (i < T.length) {
      var t = T[i];
      var j, k, L, so;

      // "bodyweight for 12, 10, 9"
      if (t.k === 'w' && (has(BODY, t.v) || (t.v === 'body' && isWord(i + 1, 'weight')))) {
        j = i + (t.v === 'body' ? 2 : 1);
        if (isW(j, CONN) || isSep(j, ':,-')) j++;
        if (isN(j) && !weightStart(j)) {
          L = readList(j, true);
          if (L.reps.length) { push(null, L.reps); i = L.end; continue; }
        }
        i = j;
        continue;
      }

      if (!isN(i)) { i++; continue; }
      var a = t.v;

      // "5 sets of 8 at 185"
      so = setsOf(i);
      if (so) {
        repeat(so.w !== null ? so.w : pendingW, so.r, so.s);
        i = so.end;
        continue;
      }
      // a stray "3 sets"
      if (isW(i + 1, SETW)) {
        if (countOk(a) && looseCount === null) looseCount = a;
        i += 2;
        continue;
      }

      j = i + 1;
      var unit = false;
      if (isW(j, WUNIT)) { unit = true; j++; }

      if (isW(j, CONN) && weightOk(a)) {
        var conn = T[j].v;
        k = j + 1;

        // "185 for 5 sets of 8"
        so = setsOf(k);
        if (so) { repeat(a, so.r, so.s); i = so.end; continue; }

        // "3 x 10 at 90": sets x reps, then the weight
        if (conn === 'x' && !unit && isN(k) && isW(k + 1, AT) && isN(k + 2) && countOk(a) && repOk(T[k].v) && weightOk(T[k + 2].v)) {
          repeat(T[k + 2].v, T[k].v, a);
          i = k + 3;
          if (isW(i, WUNIT)) i++;
          continue;
        }

        // "185 x 8 x 5": weight x reps x sets
        if (isN(k) && isW(k + 1, CONN) && isN(k + 2)) {
          var b = T[k].v, c = T[k + 2].v;
          if (!unit && countOk(a) && a <= 10 && repOk(b) && c > 30 && weightOk(c)) {
            repeat(c, b, a);                 // "3 x 10 x 90"
            i = k + 3;
            if (isW(i, WUNIT)) i++;
            continue;
          }
          if (repOk(b) && countOk(c) && !isW(k + 3, WUNIT)) {
            repeat(a, b, c);
            i = k + 3;
            if (isW(i, SETW)) i++;
            continue;
          }
        }

        if (isN(k)) {
          L = readList(k, true);
          if (L.reps.length) {
            if (conn === 'x' && !unit && L.reps.length === 1 && countOk(a) && a <= 10 && L.reps[0] <= 30) {
              repeat(null, L.reps[0], a);    // "3 x 10" with no weight: sets x reps
            } else {
              push(a, L.reps);
            }
            i = L.end;
            continue;
          }
        }
        i = j + 1;
        continue;
      }

      if (unit) {
        // "185 lbs 8 8 7", "185 lb: 8, 8, 7"
        k = j;
        if (isSep(k, ':,-')) k++;
        if (weightOk(a) && isN(k) && !weightStart(k)) {
          L = readList(k, true);
          if (L.reps.length) { push(a, L.reps); i = L.end; continue; }
        }
        if (weightOk(a)) pendingW = a;
        i = j;
        continue;
      }

      // "185: 8, 8, 7", "185 - 8/8/7"
      if (isSep(i + 1, ':-') && isN(i + 2) && !weightStart(i + 2) && weightOk(a)) {
        L = readList(i + 2, false);
        var need = T[i + 1].v === ':' ? 1 : 2;
        if (L.reps.length >= need && a > Math.max.apply(null, L.reps)) { push(a, L.reps); i = L.end; continue; }
      }

      // "185 8 8 7": a weight followed straight away by reps
      if (a > 30 || a !== Math.floor(a)) {
        if (weightOk(a) && isN(i + 1) && !weightStart(i + 1)) {
          L = readList(i + 1, false);
          if (L.reps.length >= 2 && a >= 2 * Math.max.apply(null, L.reps)) { push(a, L.reps); i = L.end; continue; }
        }
        i++;
        continue;
      }

      // "8, 8, 7 at 185", "8 reps at 185", or a bare "12, 10, 9"
      L = readList(i, false);
      if (L.reps.length) {
        var e = L.end;
        if (isW(e, AT) && isN(e + 1) && weightOk(T[e + 1].v)) {
          push(T[e + 1].v, L.reps);
          i = e + 2;
          if (isW(i, WUNIT)) i++;
          continue;
        }
        if ((L.marker || L.reps.length >= 2) && plausibleBare(L.reps)) push(null, L.reps);
        i = e;
        continue;
      }
      i++;
    }

    // "185 for 8, 3 sets"
    if (out.length === 1 && looseCount !== null && looseCount >= 2) {
      var only = out[0];
      out = [];
      for (var n = 0; n < looseCount; n++) out.push({ w: only.w, r: only.r });
    }
    return out;
  }

  /* ------------------------------------------------------------------
     Public functions
     ------------------------------------------------------------------ */

  function cleanHint(hint) {
    if (!hint || typeof hint !== 'object') return null;
    var s = Number(hint.sets), lo = Number(hint.repsMin), hi = Number(hint.repsMax);
    if (!(s >= 1 && s <= 20 && lo >= 1 && hi >= lo && hi <= 100)) return null;
    return { sets: Math.round(s), repsMin: Math.round(lo), repsMax: Math.round(hi) };
  }

  function clean(nums) {
    try {
      if (!nums || typeof nums !== 'object' || !Array.isArray(nums.sets)) return null;
      var sets = [];
      for (var i = 0; i < nums.sets.length && sets.length < 60; i++) {
        var s = nums.sets[i];
        if (!s || typeof s !== 'object') continue;
        var r = typeof s.r === 'string' ? Number(s.r) : s.r;
        if (!repOk(r)) continue;
        var w = s.w === null || s.w === undefined || s.w === '' ? null : (typeof s.w === 'string' ? Number(s.w) : s.w);
        if (w !== null && !weightOk(w)) w = null;
        sets.push({ w: w === null ? null : Math.round(w * 100) / 100, r: r });
      }
      return sets.length ? { sets: sets } : null;
    } catch (e) {
      return null;
    }
  }

  function read(text, hint) {
    try {
      if (text === null || text === undefined) return null;
      var s = String(text);
      if (!s.trim()) return null;
      var T = tokenize(s);
      if (!T.length) return null;
      if (!markNoise(T)) return null;
      return clean({ sets: parse(T, cleanHint(hint)) });
    } catch (e) {
      return null;
    }
  }

  function groups(nums) {
    var c = clean(nums);
    var out = [];
    if (!c) return out;
    c.sets.forEach(function (s) {
      var last = out[out.length - 1];
      if (last && last.w === s.w) last.reps.push(s.r);
      else out.push({ w: s.w, reps: [s.r] });
    });
    return out;
  }

  function fromGroups(list) {
    try {
      if (!Array.isArray(list)) return null;
      var sets = [];
      list.forEach(function (g) {
        if (!g || typeof g !== 'object' || !Array.isArray(g.reps)) return;
        var w = g.w === null || g.w === undefined || g.w === '' ? null : Number(g.w);
        if (w !== null && !weightOk(w)) w = null;
        g.reps.forEach(function (r) {
          r = Number(r);
          if (repOk(r)) sets.push({ w: w, r: r });
        });
      });
      return clean({ sets: sets });
    } catch (e) {
      return null;
    }
  }

  function numText(v) { return String(Math.round(v * 100) / 100); }

  function format(nums) {
    return groups(nums).map(function (g) {
      return (g.w === null ? '' : numText(g.w) + ' lb, ') + g.reps.join(' / ');
    }).join('; ');
  }

  function stats(nums) {
    var c = clean(nums);
    var out = { topWeight: null, totalReps: 0, sets: 0 };
    if (!c) return out;
    c.sets.forEach(function (s) {
      out.sets += 1;
      out.totalReps += s.r;
      if (s.w !== null && (out.topWeight === null || s.w > out.topWeight)) out.topWeight = s.w;
    });
    return out;
  }

  var Reader = { read: read, format: format, groups: groups, fromGroups: fromGroups, stats: stats, clean: clean };

  if (typeof module === 'object' && module && module.exports) module.exports = Reader;
  if (root) root.Reader = Reader;
})(typeof window !== 'undefined' ? window : (typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : null)));
