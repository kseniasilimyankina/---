import {readRaster} from './raster.js';
import {createMap} from './studio-map.js';

const $ = selector => document.querySelector(selector);
const fileInput = $('#file');
const choose = $('#choose');
const drop = $('#drop');
const status = $('#status');
const number = new Intl.NumberFormat('ru-RU');
let lastRun = 0;

function showStatus(message, error = false) {
  status.hidden = false;
  status.textContent = message;
  status.toggleAttribute('data-error', error);
}

function showRows(selector, rows) {
  $(selector).replaceChildren(...rows.map(([label, value]) => {
    const row = document.createElement('div');
    const term = document.createElement('dt');
    const description = document.createElement('dd');
    term.textContent = label;
    description.textContent = value;
    row.append(term, description);
    return row;
  }));
}

try {
  if (!globalThis.Cesium || !globalThis.GeoTIFF || !globalThis.proj4) {
    throw new Error('Не загрузились библиотеки. Проверь интернет и обнови страницу.');
  }
  const showRaster = createMap();

  async function openFile(file) {
    if (!file || choose.disabled) return;
    if (!/\.tiff?$/i.test(file.name)) {
      showStatus('Выбери файл с расширением .tif или .tiff.', true);
      return;
    }

    choose.disabled = true;
    choose.textContent = 'Загрузка…';
    showStatus('Читаем ' + file.name);
    try {
      const run = ++lastRun;
      const start = performance.now();
      const raster = await readRaster(file);
      const prepared = performance.now();
      const shown = await showRaster(raster);
      const frame = performance.now();
      $('#opacity').value = '0';
      $('#amount').textContent = '0%';
      $('#filename').textContent = file.name;
      showRows('#details', [
        ['Размер растра', number.format(raster.width) + ' × ' + number.format(raster.height) + ' px'],
        ['Размер файла', number.format(Math.round(file.size / 104857.6) / 10) + ' МиБ'],
        ['Каналы', String(raster.channels)],
        ['Бит на канал', raster.bits || '—'],
        ['Система координат', raster.name],
        ['Режим отображения', raster.mode],
        ['Класс файла', raster.kind + ' (уровень ' + raster.level + ')'],
        ['Спектральных каналов', String(raster.spectral) + (raster.hasAlpha ? ' + альфа' : '')],
        ['Тип СК', raster.crsClass],
        ['NoData', raster.noData ?? '—'],
      ]);
      const timings = [
        ['Подготовка превью', number.format(Math.round(prepared - start)) + ' мс'],
        ['Добавление слоя в Cesium', number.format(Math.round(shown.addMs)) + ' мс'],
        ['До кадра после добавления', number.format(Math.round(frame - start)) + ' мс'],
      ];
      showRows('#timings', [...timings, ['Перелёт и загрузка тайлов', 'идёт…']]);
      // Перелёт камеры идёт в фоне: итог дописываем, когда он закончится (если за это время не открыли другой файл).
      shown.settled.then(result => {
        if (run !== lastRun) return;
        showRows('#timings', [...timings, ['Перелёт и загрузка тайлов', result.ok ? number.format(Math.round(result.at - start)) + ' мс' : 'не дождались']]);
      });
      $('#layer').hidden = false;
      showStatus('Слой добавлен на карту');
    } catch (error) {
      showStatus('Ошибка: ' + error.message, true);
    } finally {
      fileInput.value = '';
      choose.textContent = 'Открыть GeoTIFF';
      choose.disabled = false;
    }
  }

  choose.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => openFile(fileInput.files[0]));
  window.addEventListener('dragover', event => {
    if (event.dataTransfer.types.includes('Files')) event.preventDefault();
  });
  window.addEventListener('drop', event => {
    if (event.dataTransfer.types.includes('Files')) event.preventDefault();
  });
  drop.addEventListener('dragover', event => {
    if (event.dataTransfer.types.includes('Files')) drop.setAttribute('data-drag', '');
  });
  drop.addEventListener('dragleave', event => {
    if (!drop.contains(event.relatedTarget)) drop.removeAttribute('data-drag');
  });
  drop.addEventListener('drop', event => {
    event.preventDefault();
    drop.removeAttribute('data-drag');
    openFile(event.dataTransfer.files[0]);
  });
} catch (error) {
  choose.disabled = true;
  showStatus(error.message, true);
}
