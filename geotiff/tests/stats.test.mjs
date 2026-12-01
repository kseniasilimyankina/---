import assert from 'node:assert/strict';
import {summarize, ruNumber, toCsv, paddedBounds} from '../stats.js';

// summarize
assert.deepEqual(summarize([3, 1, 2]), {n: 3, median: 2, min: 1, max: 3});
assert.equal(summarize([4, 1, 3, 2]).median, 2.5);
assert.equal(summarize([5, NaN, null, 7]).n, 2);
assert.ok(Number.isNaN(summarize([]).median));

// ruNumber / toCsv
assert.equal(ruNumber(436.44, 1), '436,4');
assert.equal(ruNumber(NaN), '');
const csv = toCsv(['a', 'b'], [['x;y', 'q"w'], [1, null]]);
assert.equal(csv, '\ufeffa;b\r\n"x;y";"q""w"\r\n1;\r\n');

// paddedBounds: Magadan, полоска ≈331 × 1,64 м на 61,64° с. ш.
const magadan = [147.79353, 61.638435, 147.79977, 61.638485];
const [w, s, e, n] = paddedBounds(magadan);
const cos = Math.cos(61.64 * Math.PI / 180);
const widthM = (e - w) * cos * 111320;
const heightM = (n - s) * 111320;
assert.ok(widthM > 480 && widthM < 520, 'ширина рамки ' + widthM);
assert.ok(heightM > 150 && heightM < 190, 'высота рамки ' + heightM);
assert.ok(w < magadan[0] && e > magadan[2] && s < magadan[1] && n > magadan[3]);

// клампы у полюса и у края света
const edge = paddedBounds([170, 85, 179.9, 89.95]);
assert.ok(edge[3] <= 89.9 && edge[2] <= 180);
console.log('stats.js: все проверки прошли');
