import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractSmartXYColumns,
  guessXYColumns,
  parseSmartTabularData,
} from './smartParser';

test('parses Rigaku .ras file with leading metadata markers and trailing footer', () => {
  const rasText = [
    '*RAS_DATA_START',
    '*RAS_HEADER_START',
    '*FILE_TYPE "RAS_RAW"',
    '*HW_XG_VOLTAGE_VALUE "40"',
    '*HW_XG_CURRENT_VALUE "30"',
    '*MEAS_SCAN_START "10.0000"',
    '*MEAS_SCAN_STOP "80.0000"',
    '*RAS_HEADER_END',
    '*RAS_INT_START',
    '10.0000 120.0000 1.0000',
    '10.0200 135.5000 1.0000',
    '10.0400 142.2500 1.0000',
    '10.0600 150.0000 1.0000',
    '*RAS_INT_END',
    '*RAS_DATA_END',
  ].join('\n');

  const res = parseSmartTabularData(rasText);
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.table.columnCount, 3);
    assert.equal(res.table.rows.length, 4);
    assert.equal(res.table.skippedHeaderLines, 9);
    assert.equal(res.table.skippedFooterLines, 2);
    assert.equal(res.table.rows[0][0], 10);
    assert.equal(res.table.rows[1][1], 135.5);
  }
});

test('parses European semicolon-delimited CSV with decimal commas and scientific notation', () => {
  const euCsv = [
    'Sample: LiCoO2-700C',
    'Instrument: Bruker D8 Advance',
    '2theta;Intensity;Background',
    '18,50;1,24E+03;45,2',
    '18,70;2,85e+03;44,8',
    '18,90;9,95E+03;44,1',
    '19,10;2,10e+03;43,9',
    'End of export',
  ].join('\r\n');

  const res = parseSmartTabularData(euCsv);
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.table.delimiter, 'semicolon');
    assert.equal(res.table.decimalComma, true);
    assert.equal(res.table.columnCount, 3);
    assert.deepEqual(res.table.headers, ['2theta', 'Intensity', 'Background']);
    assert.equal(res.table.rows.length, 4);
    assert.equal(res.table.rows[0][0], 18.5);
    assert.equal(res.table.rows[0][1], 1240);
    assert.equal(res.table.rows[2][2], 44.1);
    assert.equal(res.table.skippedFooterLines, 1);
  }
});

test('ignores stray numbers in leading metadata block and extracts contiguous data table', () => {
  const messy = [
    'Date 2025 04 12',
    'Operator: J. Doe',
    'Scan Range: 10 80',
    '# Wavenumber (cm-1)\tTransmittance (%T)',
    '4000.0\t98.2',
    '3996.0\t97.9',
    '3992.0\t98.1',
    '3988.0\t97.5',
    '3984.0\t96.8',
  ].join('\n');

  const res = parseSmartTabularData(messy);
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.table.delimiter, 'tab');
    assert.equal(res.table.columnCount, 2);
    assert.equal(res.table.rows.length, 5);
    assert.deepEqual(res.table.headers, ['Wavenumber (cm-1)', 'Transmittance (%T)']);
  }
});

test('supports manual skipRows override and extractSmartXYColumns', () => {
  const csv = [
    'Index,Wavelength (nm),Absorbance,Transmittance (%)',
    '1,300,2.45,0.35',
    '2,350,1.82,1.51',
    '3,400,0.42,38.02',
    '4,450,0.08,83.17',
    '5,500,0.03,93.32',
  ].join('\n');

  const res = parseSmartTabularData(csv, { skipRows: 2 });
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.table.rows.length, 4);
    assert.equal(res.table.rows[0][1], 350);
    const pts = extractSmartXYColumns(res.table, 1, 2);
    assert.equal(pts.length, 4);
    assert.deepEqual(pts[0], { x: 350, y: 1.82 });
  }
});

test('guessXYColumns matches domain-specific column names across all 5 modules', () => {
  assert.deepEqual(
    guessXYColumns(['ScanIdx', '2Theta (deg)', 'Counts', 'Residual'], 'xrd'),
    { xCol: 1, yCol: 2 }
  );
  assert.deepEqual(
    guessXYColumns(['Pixel', 'Raman Shift (cm-1)', 'Dark', 'Intensity (cps)'], 'raman'),
    { xCol: 1, yCol: 3 }
  );
  assert.deepEqual(
    guessXYColumns(['Wavenumber cm-1', 'Background', 'Transmittance %T'], 'ftir'),
    { xCol: 0, yCol: 2 }
  );
  assert.deepEqual(
    guessXYColumns(['Time', 'Wavelength (nm)', 'Reflectance (%R)'], 'tauc'),
    { xCol: 1, yCol: 2 }
  );
  assert.deepEqual(
    guessXYColumns(['Pressure (mmHg)', 'Relative Pressure (P/P0)', 'Quantity Adsorbed (cm3/g STP)'], 'bet'),
    { xCol: 1, yCol: 2 }
  );
});
