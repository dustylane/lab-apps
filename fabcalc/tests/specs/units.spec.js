T.suite('units: parse & format', function () {
  var U = FC.units;
  var cases = [["8' 6-1/2\"", 102.5], ['96', 96], ['3/4', 0.75], ['1 1/2', 1.5], ['1-1/2"', 1.5], ['2.5m', 98.42519685], ['610mm', 24.01574803],
    ['30cm', 11.81102362], ['8ft', 96], ['6 ft 3 in', 75], ["8'", 96], ["8'6\"", 102], ['96 - 1-1/2', 94.5], ['2*1-1/2', 3], ['=96/3', 32],
    ['-12', -12], ['0', 0], ['.5', 0.5], ['11-1/4', 11.25], ["1' 0-1/16\"", 12.0625], ['96 + 3/4', 96.75]];
  cases.forEach(function (c) { T.test('parse ' + c[0], function () { T.near(U.parseLength(c[0]), c[1], 1e-6); }); });
  ['abc', '', '1/0', '--3', '3//4'].forEach(function (s) { T.test('rejects ' + JSON.stringify(s), function () { T.ok(isNaN(U.parseLength(s))); }); });
  T.test('format ft-in', function () {
    T.eq(U.fmt(102.5), "8' 6-1/2\""); T.eq(U.fmt(0.75), '3/4"'); T.eq(U.fmt(96), "8'"); T.eq(U.fmt(11.25, { style: 'in' }), '11-1/4"');
    T.eq(U.fmt(23.999), "2'"); T.eq(U.fmt(0.03125), '1/16"'); T.eq(U.fmt(-1.5), '-1-1/2"'); T.eq(U.fmt(25.4 / 25.4, { style: 'mm' }), '25.4 mm');
  });
  T.test('round-trip format→parse within 1/32"', function () {
    var r = T.rng(7);
    for (var i = 0; i < 500; i++) { var v = Math.round(r() * 300 * 64) / 64; T.near(U.parseLength(U.fmt(v, { denom: 64 })), v, 1 / 128); }
  });
  T.test('money', function () { T.eq(U.money(1234.5), '$1,234.50'); T.eq(U.money(-3), '-$3.00'); });
});
