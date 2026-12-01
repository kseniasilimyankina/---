// Проверка логики studio-map.js на подставном Cesium (без браузера и WebGL).
import assert from 'node:assert/strict';

let frameHandlers = new Set(), frameCount = 0, layers = [], calls = [];
const scene = {
  globe: {baseColor: null, tilesLoaded: false},
  postRender: {addEventListener(fn) { frameHandlers.add(fn); return () => frameHandlers.delete(fn); }},
  requestRender() {}
};
const camera = {
  cancelFlight() { calls.push('cancel'); },
  setView(o) { calls.push('setView'); },
  flyTo(o) { calls.push('flyTo:' + o.duration); setTimeout(() => o.complete(), o.duration * 1000); }
};
globalThis.Cesium = {
  Viewer: class { constructor() { this.scene = scene; this.camera = camera;
    this.imageryLayers = {addImageryProvider: p => { const l = {p, alpha: 1}; layers.push(l); scene.globe.tilesLoaded = false; return l; },
                          remove: l => { layers = layers.filter(x => x !== l); }}; } },
  Color: {fromCssColorString: s => s},
  OpenStreetMapImageryProvider: class {},
  SingleTileImageryProvider: {fromUrl: async (url, o) => ({url, o})},
  Rectangle: {fromDegrees: (...a) => a}
};
globalThis.document = {querySelector: () => null};
// «кадры» каждые 10 мс; тайлы считаются загруженными через 5 кадров после добавления слоя
const timer = setInterval(() => { frameCount++; if (frameCount % 5 === 0) scene.globe.tilesLoaded = true; frameHandlers.forEach(fn => fn()); }, 10);

const {createMap} = await import('../studio-map.js');
const show = createMap({controls: false});
const raster = {blob: new Blob(['x']), bounds: [147.7935, 61.6384, 147.7998, 61.6385]};

// 1) мгновенный режим (замеры)
let r = await show(raster, {fly: false});
assert.ok(r.frameOk && r.frameMs >= 0 && r.addMs >= 0);
let s = await r.settled;
assert.ok(s.ok, 'тайлы должны считаться загруженными');
assert.ok(calls.includes('setView') && !calls.some(c => c.startsWith('flyTo')));
assert.equal(layers.length, 2); // подложка OSM + растр

// 2) режим с перелётом: settled ждёт конца полёта (0.2 с)
calls = [];
const t = performance.now();
r = await show(raster, {fly: true, duration: 0.2});
assert.ok(calls.includes('flyTo:0.2'));
s = await r.settled;
assert.ok(s.ok && s.at - t >= 190, 'settled не раньше конца перелёта: ' + (s.at - t));
assert.equal(layers.length, 2); // старый слой заменён, не накапливается

// 3) clear убирает слой
show.clear();
assert.equal(layers.length, 1);

// 4) неактивная вкладка: кадров нет — не должно зависнуть навсегда
clearInterval(timer);
frameHandlers.clear();
const t2 = performance.now();
const slow = await show(raster, {fly: false}).catch(e => e);
assert.ok(slow.frameOk === false, 'без кадров frameOk должен быть false');
assert.ok(performance.now() - t2 < 6000);
console.log('studio-map.js (на моках): все проверки прошли');
process.exit(0);
