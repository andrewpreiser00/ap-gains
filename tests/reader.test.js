/* Run with:  node tests/reader.test.js  */
var path = require('path');
var Reader = require(path.join(__dirname, '..', 'reader.js'));

var H58 = { sets: 5, repsMin: 6, repsMax: 8 };
var H312 = { sets: 3, repsMin: 10, repsMax: 12 };

// [input, hint, expected "Read as" text or null]
var CASES = [
  // the forms named in the spec
  ['185 for 8, 8, 7, 6, 5', undefined, '185 lb, 8 / 8 / 7 / 6 / 5'],
  ['185 for 8, 8, 7, 6, 5, felt strong, seat 4', undefined, '185 lb, 8 / 8 / 7 / 6 / 5'],
  ['185 for 8, then 190 for 7 and 6', undefined, '185 lb, 8; 190 lb, 7 / 6'],
  ['185 x 8 x 5', undefined, '185 lb, 8 / 8 / 8 / 8 / 8'],
  ['5 sets of 8 at 185', undefined, '185 lb, 8 / 8 / 8 / 8 / 8'],
  ['one eighty five for eight, eight, seven, six, five', undefined, '185 lb, 8 / 8 / 7 / 6 / 5'],
  ['185 pounds for 8 reps, 8 reps, and 7 reps', undefined, '185 lb, 8 / 8 / 7'],
  ['185 lbs by 8, 8 and 7', undefined, '185 lb, 8 / 8 / 7'],
  ['185 times 8', undefined, '185 lb, 8'],
  ['3 x 10 at 90', undefined, '90 lb, 10 / 10 / 10'],
  ['92.5 for 10, 10, 9', undefined, '92.5 lb, 10 / 10 / 9'],
  ['bodyweight for 12, 10, 9', undefined, '12 / 10 / 9'],
  ['machine was taken, used cables instead', undefined, null],
  ['felt strong, seat 4', undefined, null],
  ['', undefined, null],
  ['   ', undefined, null],
  [null, undefined, null],
  [undefined, undefined, null],
  ['185 for 8 8 7 6 5', undefined, '185 lb, 8 / 8 / 7 / 6 / 5'],
  ['185 for 8, 8, 7, 6 and 5', undefined, '185 lb, 8 / 8 / 7 / 6 / 5'],
  ['did 185 for 5 sets of 8', undefined, '185 lb, 8 / 8 / 8 / 8 / 8'],

  // typed shorthand
  ['185x8x5', undefined, '185 lb, 8 / 8 / 8 / 8 / 8'],
  ['185 x 8, 8, 7', undefined, '185 lb, 8 / 8 / 7'],
  ['5x8 @ 185', undefined, '185 lb, 8 / 8 / 8 / 8 / 8'],
  ['5x8@185', undefined, '185 lb, 8 / 8 / 8 / 8 / 8'],
  ['185: 8, 8, 7', undefined, '185 lb, 8 / 8 / 7'],
  ['185 - 8/8/7', undefined, '185 lb, 8 / 8 / 7'],
  ['185lbs 8/8/7', undefined, '185 lb, 8 / 8 / 7'],
  ['185# x 8', undefined, '185 lb, 8'],
  ['8,8,7 @ 185', undefined, '185 lb, 8 / 8 / 7'],
  ['185 8 8 7', undefined, '185 lb, 8 / 8 / 7'],
  ['185x8, 190x7, 190x6', undefined, '185 lb, 8; 190 lb, 7 / 6'],
  ['185 for 8 then dropped to 165 for 10', undefined, '185 lb, 8; 165 lb, 10'],
  ['90 for 12, 12, 10 per leg', undefined, '90 lb, 12 / 12 / 10'],
  ['47.5 for 12', undefined, '47.5 lb, 12'],
  ['bw x 12, 10', undefined, '12 / 10'],
  ['5, 5, 5', undefined, '5 / 5 / 5'],
  ['seat 4, 185 for 8, 8, 7, shoulder felt fine', undefined, '185 lb, 8 / 8 / 7'],
  ['3 sets 185 for 8', undefined, '185 lb, 8 / 8 / 8'],
  ['185 for 8, 5 sets', undefined, '185 lb, 8 / 8 / 8 / 8 / 8'],
  ['3x10', undefined, '10 / 10 / 10'],
  ['185 LBS FOR 8, 8, 7', undefined, '185 lb, 8 / 8 / 7'],
  ['8 reps at 185', undefined, '185 lb, 8'],
  ['3 sets of 12', undefined, '12 / 12 / 12'],
  ['185 for 12-10-8', undefined, '185 lb, 12 / 10 / 8'],

  // dictated
  ['I did one eighty five for eight eight seven', undefined, '185 lb, 8 / 8 / 7'],
  ['two twenty five for five', undefined, '225 lb, 5'],
  ['one hundred and eighty five pounds for eight reps', undefined, '185 lb, 8'],
  ['ninety two point five for ten, ten, nine', undefined, '92.5 lb, 10 / 10 / 9'],
  ['185 for eight, 8, seven', undefined, '185 lb, 8 / 8 / 7'],
  ['185 for 88765', undefined, '185 lb, 8 / 8 / 7 / 6 / 5'],
  ['185 for 88765', H58, '185 lb, 8 / 8 / 7 / 6 / 5'],
  ['90 for 121210', H312, '90 lb, 12 / 12 / 10'],
  ['185 for 8. 8. 7.', undefined, '185 lb, 8 / 8 / 7'],
  ['Okay so 185 for 8 and then 8 and then 7', undefined, '185 lb, 8 / 8 / 7'],
  ['five sets of eight at one eighty five', undefined, '185 lb, 8 / 8 / 8 / 8 / 8'],
  ['185 for eight twelve', undefined, '185 lb, 8 / 12'],
  ['eighty-five for twelve, twelve, ten', undefined, '85 lb, 12 / 12 / 10'],

  // numbers that are not sets
  ['seat 4', undefined, null],
  ['pin 6 on the stack', undefined, null],
  ['bench at 30 degrees', undefined, null],
  ['felt like a 7 out of 10', undefined, null],
  ['RPE 9', undefined, null],
  ['same as 11/24', undefined, null],
  ['machine 2 was taken', undefined, null],
  ['2 warm up sets then 185 for 8, 8, 7', undefined, '185 lb, 8 / 8 / 7'],
  ['aimed for 6 to 8, got 185 for 8, 7, 6', undefined, '185 lb, 8 / 7 / 6'],
  ['added 5 pounds', undefined, null],
  ['up 10 from last week', undefined, null],
  ['2 plates and a 25 per side', undefined, null],
  ['80 kg for 8, 8, 7', undefined, null],
  ['3 people waiting', undefined, null],
  ['only did 3', undefined, null],
  ['skipped set 4', undefined, null],
  ['185 for 0', undefined, null],
  ['185 for 500', undefined, null],
  ['added 5 pounds, 190 for 8, 7, 6', undefined, '190 lb, 8 / 7 / 6'],
  ['went from 185 to 190 for 7, 6', undefined, '190 lb, 7 / 6'],
  ['20 12 12 10', undefined, null],
  ['Nov 24 was better', undefined, null],
  ['did it on the 3rd machine', undefined, null],
  ['185 for 8, 8, 7 on Dec 1', undefined, '185 lb, 8 / 8 / 7'],
  ['used the 20 lb band', undefined, null],
  ['1e9', undefined, null],
  ['-5', undefined, null],
  ['00008', undefined, null]
];

var failed = 0;
var passed = 0;

function check(label, got, want) {
  var a = JSON.stringify(got), b = JSON.stringify(want);
  if (a === b) { passed++; return; }
  failed++;
  console.log('FAIL ' + label + '\n   expected ' + b + '\n   actual   ' + a);
}

CASES.forEach(function (c) {
  var out = null;
  try {
    var nums = Reader.read(c[0], c[1]);
    out = nums ? Reader.format(nums) : null;
  } catch (e) {
    out = 'THREW ' + e.message;
  }
  check('read ' + JSON.stringify(c[0]), out, c[2]);
});

// helpers
var n = Reader.read('185 for 8, then 190 for 7 and 6');
check('groups', Reader.groups(n), [{ w: 185, reps: [8] }, { w: 190, reps: [7, 6] }]);
check('stats', Reader.stats(n), { topWeight: 190, totalReps: 21, sets: 3 });
check('stats null', Reader.stats(null), { topWeight: null, totalReps: 0, sets: 0 });
check('format null', Reader.format(null), '');
check('groups null', Reader.groups(null), []);
check('fromGroups', Reader.format(Reader.fromGroups([{ w: '185', reps: ['8', 8, 'x', 0] }, { w: null, reps: [12] }, { w: 5, reps: [] }])), '185 lb, 8 / 8; 12');
check('fromGroups empty', Reader.fromGroups([{ w: 185, reps: [] }]), null);
check('fromGroups junk', Reader.fromGroups('nope'), null);
check('clean junk', Reader.clean({ sets: [{ w: 'abc', r: 8 }, { r: 0 }, null, { w: 185, r: 7.5 }, { w: 99999, r: 5 }] }), { sets: [{ w: null, r: 8 }, { w: null, r: 5 }] });
check('clean null', Reader.clean(null), null);
check('clean is repeatable', Reader.clean(Reader.clean(n)), Reader.clean(n));
check('bodyweight stats', Reader.stats(Reader.read('bodyweight for 12, 10, 9')), { topWeight: null, totalReps: 31, sets: 3 });

// never throws, never hangs
var odd = [0, 12, true, {}, [], 'x'.repeat(50000), '1 '.repeat(20000), '\u{1F4AA} 185 for 8 \u{1F4AA}', '\n\n185\nfor\n8\n', ',,,,;;;;////', '185 for for for', 'x x x x', '9999999999999999999999', 'for 8', '185 for', NaN, function () {}];
odd.forEach(function (v, i) {
  try { Reader.read(v); Reader.read(v, H58); Reader.format(v); Reader.groups(v); Reader.stats(v); Reader.clean(v); Reader.fromGroups(v); passed++; }
  catch (e) { failed++; console.log('FAIL threw on odd input #' + i + ': ' + e.message); }
});

// loads as a plain browser script too
var vm = require('vm');
var fs = require('fs');
var box = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'reader.js'), 'utf8'), box);
check('browser global', typeof (box.window.Reader && box.window.Reader.read), 'function');

console.log(failed ? failed + ' FAILED, ' + passed + ' passed' : 'All ' + passed + ' passed');
process.exit(failed ? 1 : 0);
