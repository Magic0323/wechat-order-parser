/**
 * Generate CSV, XLSX, and HTML table output.
 */

const fs = require('fs');
const path = require('path');
const { writeXlsx } = require('./xlsx-writer');

const HEADERS = ['日期', '客户', '货号', '数量', '单价', '合计'];

/**
 * @param {Array}  rows     parsed entries: [{货号,数量,日期,客户,单价,合计}]
 * @param {string} outDir   output directory
 * @param {string} baseName file base name (without extension)
 * @returns {{csv:string, html:string, xlsx:string}} output file paths
 */
function output(rows, outDir, baseName) {
  const csvPath = path.join(outDir, `${baseName}.csv`);
  const htmlPath = path.join(outDir, `${baseName}.html`);
  const xlsxPath = path.join(outDir, `${baseName}.xlsx`);

  // --- CSV ---
  let csv = '﻿' + HEADERS.join(',') + '\n';  // BOM for Excel
  let prevDate = '', prevCustomer = '';
  for (const r of rows) {
    const date = r.日期 || '';
    const customer = r.客户 || '';
    csv += HEADERS.map(h => {
      if (h === '日期') return csvEscape(date === prevDate ? '' : date);
      if (h === '客户') return csvEscape(customer === prevCustomer ? '' : customer);
      return csvEscape(r[h] || '');
    }).join(',') + '\n';
    prevDate = date;
    prevCustomer = customer;
  }
  fs.writeFileSync(csvPath, csv, 'utf-8');

  // --- XLSX ---
  writeXlsx(rows, csvPath.replace(/\.csv$/, '.xlsx'));

  // --- HTML ---
  let html = `<!DOCTYPE html>
<html lang="zh">
<head>
<meta charset="UTF-8">
<title>${baseName}</title>
<style>
*{margin:0;padding:0;box-sizing:border-box}
body{font-family:"Microsoft YaHei",-apple-system,sans-serif;background:#0f0f1a;color:#d0d0d0;padding:20px}
h1{font-size:20px;color:#e94560;margin-bottom:16px}
table{width:100%;border-collapse:collapse;font-size:14px;background:#1a1a2e}
th,td{padding:8px 14px;text-align:left;border-bottom:1px solid #16213e}
th{color:#888;font-weight:500;position:sticky;top:0;background:#1a1a2e}
tr:hover td{background:rgba(255,255,255,.03)}
.num{text-align:right;font-variant-numeric:tabular-nums}
</style>
</head>
<body>
<h1>${baseName}</h1>
<table><thead><tr>${HEADERS.map(h => `<th class="${isNum(h) ? 'num' : ''}">${h}</th>`).join('')}</tr></thead><tbody>
`;
  prevDate = ''; prevCustomer = '';
  for (const r of rows) {
    const date = r.日期 || '';
    const customer = r.客户 || '';
    html += '<tr>' + HEADERS.map(h => {
      const cls = isNum(h) ? 'num' : '';
      let val = String(r[h] || '');
      if (h === '日期') val = date === prevDate ? '' : date;
      if (h === '客户') val = customer === prevCustomer ? '' : customer;
      return `<td class="${cls}">${escHtml(val)}</td>`;
    }).join('') + '</tr>\n';
    prevDate = date;
    prevCustomer = customer;
  }
  html += `</tbody></table>
<p style="margin-top:12px;color:#888;font-size:12px">${rows.length} 条记录</p>
</body></html>`;
  fs.writeFileSync(htmlPath, html, 'utf-8');

  return { csv: csvPath, html: htmlPath, xlsx: xlsxPath };
}

function csvEscape(v) {
  if (/[,"\n]/.test(v)) return '"' + v.replace(/"/g, '""') + '"';
  return v;
}

function escHtml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function isNum(h) { return h === '数量' || h === '单价' || h === '合计'; }

module.exports = { output };