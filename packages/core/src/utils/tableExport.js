// Helper ekspor tabel ke CSV (aman dari formula injection) atau XLSX (penulis internal tanpa dependensi).
const { safeCell } = require('#core/utils/csv');
const { buildXlsx } = require('#core/utils/xlsxWriter');

function sendTable(res, { format, filename, sheet = 'Data', header, rows, widths }) {
  const base = String(filename || 'ekspor').replace(/[^\w.-]+/g, '-').slice(0, 120);
  if (format === 'csv') {
    const csv = `﻿${[header, ...rows].map((r) => r.map(safeCell).join(',')).join('\r\n')}\r\n`;
    res.set('Content-Disposition', `attachment; filename="${base}.csv"`);
    return res.type('text/csv').send(csv);
  }
  res.set('Content-Disposition', `attachment; filename="${base}.xlsx"`);
  return res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    .send(buildXlsx([{ name: String(sheet).slice(0, 31), rows: [header, ...rows], widths }]));
}

const wantsExport = (req) => req.query.format === 'csv' || req.query.format === 'xlsx';

module.exports = { sendTable, wantsExport };
