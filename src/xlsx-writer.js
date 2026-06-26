/**
 * Excel (.xlsx) writer using the xlsx package.
 */

const XLSX = require('xlsx');
const fs = require('fs');
const path = require('path');

const HEADERS = ['日期', '客户', '货号', '数量', '单价', '合计'];

/**
 * Generate Excel file from rows.
 * @param {Array} rows
 * @param {string} filePath - absolute path, .xlsx extension
 */
function writeXlsx(rows, filePath) {
  const data = rows.map(r => HEADERS.map(h => r[h] || ''));
  data.unshift(HEADERS);

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(data);

  // Set column widths
  ws['!cols'] = HEADERS.map(() => ({ wch: 14 }));

  XLSX.utils.book_append_sheet(wb, ws, '订单');
  XLSX.writeFile(wb, filePath);
}

/**
 * Generate Excel buffer from rows (for HTTP download).
 * @param {Array} rows
 * @returns {Buffer}
 */
function xlsxBuffer(rows) {
  const data = rows.map(r => HEADERS.map(h => r[h] || ''));
  data.unshift(HEADERS);

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(data);
  ws['!cols'] = HEADERS.map(() => ({ wch: 14 }));
  XLSX.utils.book_append_sheet(wb, ws, '订单');

  return Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
}

module.exports = { writeXlsx, xlsxBuffer };