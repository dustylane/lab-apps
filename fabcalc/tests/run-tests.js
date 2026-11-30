#!/usr/bin/env node
/* Run:  node tests/run-tests.js          (all specs)
 *       node tests/run-tests.js cutopt   (only specs whose file name contains "cutopt") */
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm');
var root = path.join(__dirname, '..');
var list = require('./specs.list.js');
var ctx = { console: console, Math: Math, Date: Date, JSON: JSON };
ctx.globalThis = ctx; vm.createContext(ctx);
function load(f) { vm.runInContext(fs.readFileSync(f, 'utf8'), ctx, { filename: f }); }
list.FC_CORE.forEach(function (f) { load(path.join(root, 'js', 'core', f)); });
load(path.join(__dirname, 'harness.js'));
var filter = process.argv[2];
var t0 = Date.now();
list.FC_SPECS.filter(function (f) { return !filter || f.indexOf(filter) >= 0; }).forEach(function (f) { load(path.join(__dirname, 'specs', f)); });
var r = ctx.T.results, fail = r.filter(function (x) { return !x.ok; });
var bySuite = {};
r.forEach(function (x) { (bySuite[x.suite] = bySuite[x.suite] || []).push(x); });
Object.keys(bySuite).forEach(function (s) {
  var xs = bySuite[s], f = xs.filter(function (x) { return !x.ok; }).length;
  console.log((f ? '✗ ' : '✓ ') + s + '  (' + (xs.length - f) + '/' + xs.length + ')');
  xs.forEach(function (x) { if (!x.ok) console.log('    ✗ ' + x.name + '\n      ' + x.msg); });
});
console.log('\n' + (r.length - fail.length) + '/' + r.length + ' passed in ' + (Date.now() - t0) + ' ms');
process.exit(fail.length ? 1 : 0);
