import {readRaster} from './raster.js';
import {createMap} from './studio-map.js';
import {summarize, ruNumber, toCsv} from './stats.js';

const $ = selector => document.querySelector(selector);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const mib = bytes => bytes / 1048576;

let files = [];
let runRows = [];      // по одной записи на прогон
let summaryRows = [];  // по одной записи на файл
let busy = false;

function gpuName() {
  try {
    const gl = document.createElement('canvas').getContext('webgl');
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'недоступно';
  } catch { return 'недоступно'; }
}

function environment() {
  const brands = navigator.userAgentData?.brands?.filter(b => !/not.?a.?brand/i.test(b.brand)).map(b => b.brand + ' ' + b.version).join(', ');
  return [
    ['Браузер', brands || navigator.userAgent],
    ['ОС', navigator.userAgentData?.platform || navigator.platform],
    ['Логических ядер CPU', navigator.hardwareConcurrency ?? 'н/д'],
    ['Память (приблизительно), ГБ', navigator.deviceMemory ?? 'н/д (Firefox и Safari не сообщают)'],
    ['GPU', gpuName()],
    ['Экран, px / масштаб', screen.width + '×' + screen.height + ' / ' + devicePixelRatio],
    ['Окно карты, px', '960×540 (фиксировано)'],
    ['CesiumJS', globalThis.Cesium?.VERSION ?? '—'],
    ['Дата', new Date().toLocaleString('ru-RU')]
  ];
}

function renderTable(table, header, rows) {
  table.replaceChildren();
  const heading = table.createTHead().insertRow();
  for (const label of header) {
    const cell = document.createElement('th');
    cell.scope = 'col';
    cell.textContent = label;
    heading.append(cell);
  }
  const body = table.createTBody();
  for (const values of rows) {
    const row = body.insertRow();
    for (const value of values) row.insertCell().textContent = value ?? '';
  }
}

const RUN_HEADER = ['Файл', 'Режим', 'Размер, МиБ', 'Подготовка, мс', 'До кадра после добавления, мс', 'Прогон', 'Класс', 'Добавление слоя, мс', 'Тайлы загружены, мс', 'Статус'];
const SUMMARY_HEADER = ['Файл', 'Класс', 'Размер, МиБ', 'Прогонов', 'Подготовка, медиана', 'мин', 'макс', 'До кадра, медиана', 'мин', 'макс', 'Тайлы загружены, медиана', 'Первый прогон: до кадра'];

const runLine = r => [r.name, r.mode, ruNumber(r.size, 1), ruNumber(r.prep), ruNumber(r.frame), r.run, r.kind, ruNumber(r.add), ruNumber(r.settled), r.error || r.status];

function drawRuns() {
  renderTable($('#runs-table'), RUN_HEADER, runRows.map(runLine));
}

function drawSummary() {
  summaryRows = [];
  for (const file of files) {
    const rows = runRows.filter(r => r.file === file && r.status === 'ок' && !r.error);
    if (!rows.length) continue;
    const prep = summarize(rows.map(r => r.prep));
    const frame = summarize(rows.map(r => r.frame));
    const settled = summarize(rows.map(r => r.settled));
    summaryRows.push([file.name, rows[0].kind, ruNumber(rows[0].size, 1), rows.length, ruNumber(prep.median), ruNumber(prep.min), ruNumber(prep.max),
      ruNumber(frame.median), ruNumber(frame.min), ruNumber(frame.max), ruNumber(settled.median), ruNumber(rows.find(row => row.run === 1)?.frame)]);
  }
  renderTable($('#summary-table'), SUMMARY_HEADER, summaryRows);
}

function download(name, text) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], {type: 'text/csv;charset=utf-8'}));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

try {
  if (!globalThis.Cesium || !globalThis.GeoTIFF || !globalThis.proj4) throw new Error('Не загрузились библиотеки. Проверь интернет и обнови страницу.');
  const showRaster = createMap({controls: false});
  const envRows = environment();
  $('#env').replaceChildren(...envRows.map(([k, v]) => {
    const row = document.createElement('div');
    const dt = document.createElement('dt');
    const dd = document.createElement('dd');
    dt.textContent = k;
    dd.textContent = v;
    row.append(dt, dd);
    return row;
  }));

  $('#choose').addEventListener('click', () => $('#files').click());
  $('#files').addEventListener('change', () => {
    files = [...$('#files').files].filter(f => /\.tiff?$/i.test(f.name));
    $('#chosen').textContent = files.length ? 'Выбрано файлов: ' + files.length + ' (' + files.map(f => f.name).join(', ') + ')' : 'Подходящих файлов нет';
    $('#start').disabled = !files.length;
  });
  $('#copy-env').addEventListener('click', () => navigator.clipboard.writeText(envRows.map(([k, v]) => k + ': ' + v).join('\n') + '\nПрогонов на файл: ' + $('#runs').value));
  $('#dl-runs').addEventListener('click', () => download('measurements-runs.csv', toCsv(RUN_HEADER, runRows.map(runLine))));
  $('#dl-summary').addEventListener('click', () => download('measurements-summary.csv', toCsv(SUMMARY_HEADER, summaryRows)));

  $('#start').addEventListener('click', async () => {
    if (busy || !files.length) return;
    busy = true;
    runRows = [];
    $('#start').disabled = $('#choose').disabled = true;
    const runs = Math.min(20, Math.max(1, Number($('#runs').value) || 5));
    for (const [fileIndex, file] of files.entries()) {
      for (let run = 1; run <= runs; run++) {
        $('#status').textContent = 'Файл ' + (fileIndex + 1) + '/' + files.length + ' (' + file.name + '), прогон ' + run + '/' + runs;
        const record = {file, name: file.name, size: mib(file.size), run, status: 'ок'};
        try {
          showRaster.clear();
          await sleep(300);                       // дать Cesium отрисовать глобус без слоя
          const start = performance.now();
          const raster = await readRaster(file);
          const prep = performance.now() - start;
          const shown = await showRaster(raster, {fly: false});  // без перелёта: анимация не должна попадать в замер
          const settled = await shown.settled;
          Object.assign(record, {
            mode: raster.mode, kind: raster.kind,
            prep, add: shown.addMs,
            frame: shown.frameOk ? prep + shown.frameMs : NaN,          // от начала обработки, как в панели и в measurements.csv
            settled: settled.ok ? settled.at - start : NaN,
            status: shown.frameOk && settled.ok ? 'ок' : 'не дождались кадра (вкладка неактивна?)'
          });
        } catch (error) {
          record.error = error.message;
        }
        runRows.push(record);
        drawRuns();
        await sleep(500);
      }
      drawSummary();
    }
    showRaster.clear();
    $('#status').textContent = 'Готово. Скачайте CSV и запишите условия замеров.';
    $('#dl-runs').disabled = $('#dl-summary').disabled = false;
    $('#start').disabled = $('#choose').disabled = busy = false;
  });
} catch (error) {
  $('#status').textContent = error.message;
  $('#status').classList.add('bad');
}
