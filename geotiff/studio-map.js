import {paddedBounds} from './stats.js';

// createMap() создаёт глобус Cesium и возвращает функцию showRaster(raster, options).
//   raster  — результат readRaster: нужны только blob и bounds.
//   options — {fly: true, duration: 2.5}; fly:false ставит камеру сразу, без анимации (для замеров).
// showRaster возвращает {addMs, frameMs, frameOk, settled}:
//   addMs    — сколько заняло добавление слоя в Cesium (создание провайдера и слоя);
//   frameMs  — от начала showRaster до первого отрисованного кадра после добавления;
//   settled  — промис: когда закончен перелёт (если был) и Cesium загрузил все видимые тайлы.
// Время считается от начала showRaster. Абсолютная отметка конца лежит в settled.at.
export function createMap({container = 'map', controls = true} = {}) {
  const viewer = new Cesium.Viewer(container, {
    baseLayer: false, baseLayerPicker: false, geocoder: false, animation: false,
    timeline: false, sceneModePicker: false, navigationHelpButton: false
  });
  viewer.scene.globe.baseColor = Cesium.Color.fromCssColorString('#213945');
  viewer.imageryLayers.addImageryProvider(new Cesium.OpenStreetMapImageryProvider({maximumLevel: 18}));

  if (controls) {
    for (const [selector, direction] of [['#zoom-in', 1], ['#zoom-out', -1]]) {
      document.querySelector(selector)?.addEventListener('click', () => {
        viewer.camera.cancelFlight();
        viewer.camera.zoomIn(direction * viewer.camera.positionCartographic.height * 0.35);
        viewer.scene.requestRender();
      });
    }
  }

  let current;
  let marker;
  const opacity = controls ? document.querySelector('#opacity') : null;
  opacity?.addEventListener('input', () => {
    if (!current) return;
    current.alpha = 1 - Number(opacity.value) / 100;
    if (marker) marker.show = current.alpha > 0;
    document.querySelector('#amount').textContent = opacity.value + '%';
    viewer.scene.requestRender();
  });

  // Ждёт, пока на очередном кадре check() вернёт true. По таймеру сдаётся и возвращает ok:false.
  // Таймер нужен потому, что в неактивной вкладке браузер не рисует кадры и postRender не приходит.
  function waitFor(check, timeout) {
    return new Promise(resolve => {
      let done = false;
      const finish = ok => {
        if (done) return;
        done = true;
        off();
        clearTimeout(timer);
        resolve({ok, at: performance.now()});
      };
      const off = viewer.scene.postRender.addEventListener(() => { if (check()) finish(true); });
      const timer = setTimeout(() => finish(false), timeout);
      viewer.scene.requestRender();
    });
  }

  async function showRaster(raster, {fly = true, duration = 2.5} = {}) {
    const t0 = performance.now();
    const rectangle = Cesium.Rectangle.fromDegrees(...raster.bounds);
    const target = Cesium.Rectangle.fromDegrees(...paddedBounds(raster.bounds));
    const url = URL.createObjectURL(raster.blob);
    try {
      // Превью — одна картинка, привязанная к прямоугольнику в градусах WGS 84.
      const provider = await Cesium.SingleTileImageryProvider.fromUrl(url, {rectangle});
      const layer = viewer.imageryLayers.addImageryProvider(provider);
      if (current) viewer.imageryLayers.remove(current);
      current = layer;
      if (controls) {
        if (marker) viewer.entities.remove(marker);
        marker = undefined;
        const [west, south, east, north] = raster.bounds;
        const latitude = (south + north) / 2;
        const width = (east - west) * Math.cos(latitude * Math.PI / 180);
        const height = north - south;
        if (Math.max(width, height) >= 40 * Math.min(width, height)) {
          marker = viewer.entities.add({
            position: Cesium.Cartesian3.fromDegrees((west + east) / 2, latitude),
            point: {
              pixelSize: 13,
              color: Cesium.Color.fromCssColorString('#d6fa80'),
              outlineColor: Cesium.Color.BLACK,
              outlineWidth: 3,
              disableDepthTestDistance: Number.POSITIVE_INFINITY,
            },
          });
        }
      }
      const addMs = performance.now() - t0;

      // Камера: перелёт к снимку или мгновенная постановка.
      viewer.camera.cancelFlight();
      let flight = null;
      if (fly) {
        flight = new Promise(resolve => viewer.camera.flyTo({
          destination: target, duration,
          complete: () => resolve(true), cancel: () => resolve(false)
        }));
      } else {
        viewer.camera.setView({destination: target});
      }

      const frame = await waitFor(() => true, 5000);
      let flightDone = !flight;
      flight?.then(() => { flightDone = true; });
      let frames = 0;
      // Два кадра подряд нужны, чтобы Cesium успел запросить тайлы для нового слоя
      // и флаг tilesLoaded не остался от предыдущего состояния.
      const settled = waitFor(() => ++frames >= 2 && flightDone && viewer.scene.globe.tilesLoaded, 30000);
      return {addMs, frameMs: frame.at - t0, frameOk: frame.ok, settled};
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  // Убирает слой и возвращает камеру на глобус целиком: для чистого старта между прогонами замеров.
  showRaster.clear = () => {
    if (current) viewer.imageryLayers.remove(current);
    current = undefined;
    if (marker) viewer.entities.remove(marker);
    marker = undefined;
    viewer.camera.cancelFlight();
  };
  showRaster.viewer = viewer;
  return showRaster;
}
