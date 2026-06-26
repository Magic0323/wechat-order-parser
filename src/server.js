/**
 * Web UI server for wechat-order-parser.
 * Usage: node src/server.js  →  http://localhost:3456
 */

const http = require('http');
const fs = require('fs');
const path = require('path');

const XLSX = require('xlsx');
const { parseOcrCsv } = require('./csv-reader');
const { parseOrderText } = require('./parser');
const { parseWithLLM } = require('./llm');
const { xlsxBuffer } = require('./xlsx-writer');

const PORT = process.env.PORT || 3456;
const HTML_PATH = path.join(__dirname, '..', 'public', 'index.html');

const HEADERS = ['日期', '客户', '货号', '数量', '单价', '合计'];

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === 'GET' && req.url === '/') {
      serveHtml(res);
    } else if (req.method === 'POST' && req.url === '/api/parse') {
      await handleParse(req, res);
    } else if (req.method === 'POST' && req.url === '/api/export') {
      await handleExport(req, res);
    } else if (req.method === 'GET' && req.url === '/api/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    } else {
      res.writeHead(404);
      res.end('Not found');
    }
  } catch (err) {
    console.error('[server]', err.message);
    res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: err.message }));
  }
});

function serveHtml(res) {
  const html = fs.readFileSync(HTML_PATH, 'utf-8');
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
}

async function handleParse(req, res) {
  const { fields, files } = await parseMultipart(req);
  const file = files.file;
  if (!file) {
    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'No file uploaded' }));
    return;
  }

  const isXlsx = file.filename && /\.xlsx$/i.test(file.filename);
  let records;
  if (isXlsx) {
    records = parseXlsxRecords(file.buffer);
  } else {
    records = parseOcrCsv(file.buffer.toString('utf-8'));
  }

  const allRows = [];
  const unparsedLines = [];
  let llmRecovered = 0;

  // Direct xlsx (already structured) — return immediately
  if (records.length > 0 && records[0]._direct) {
    for (const r of records) { delete r._direct; allRows.push(r); }
    mergeRows(allRows);
    allRows.sort(compareRows);
    sendResult(res, allRows, 0, 0);
    return;
  }

  for (const rec of records) {
    const date = rec.timestamp.slice(0, 10);
    const sender = rec.sender;
    const result = parseOrderText(rec.text);
    for (const e of result.entries) {
      if (!e.货号) continue;
      e.日期 = date;
      e.客户 = sender || '';
      allRows.push(e);
    }
    for (const line of result.unparsed) {
      unparsedLines.push({ date, sender, line });
    }
  }

  if (unparsedLines.length > 0) {
    const llmEntries = await parseWithLLM(unparsedLines.map(u => u.line));
    for (const e of llmEntries) {
      if (!e.货号) continue;
      e.日期 = unparsedLines[0].date;
      e.客户 = unparsedLines[0].sender || '';
      allRows.push(e);
    }
    llmRecovered = llmEntries.filter(e => e.货号).length;
  }

  mergeRows(allRows);
  allRows.sort(compareRows);
  sendResult(res, allRows, unparsedLines.length, llmRecovered);
}

function mergeRows(rows) {
  const merged = {};
  for (const r of rows) {
    const key = `${r.日期 || ''}|${r.客户 || ''}|${r.货号 || ''}`;
    if (merged[key]) {
      merged[key].数量 = (Number(merged[key].数量) || 0) + (Number(r.数量) || 0);
    } else {
      merged[key] = { ...r };
    }
  }
  // Replace in-place
  rows.length = 0;
  rows.push(...Object.values(merged));
}

function compareRows(a, b) {
  if (a.日期 !== b.日期) return b.日期.localeCompare(a.日期);
  if (a.客户 !== b.客户) return (a.客户 || '').localeCompare(b.客户 || '');
  return (a.货号 || '').localeCompare(b.货号 || '');
}

function sendResult(res, rows, unparsed, llmRecovered) {
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify({
    rows,
    unparsed,
    llmRecovered,
    customers: [...new Set(rows.map(r => r.客户).filter(Boolean))],
  }));
}

async function handleExport(req, res) {
  const body = await readBody(req);
  const { rows, format } = JSON.parse(body);

  if (format === 'xlsx') {
    const buf = xlsxBuffer(rows);
    res.writeHead(200, {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="orders.xlsx"',
    });
    res.end(buf);
  } else {
    let csv = '﻿' + HEADERS.join(',') + '\n';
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
    res.writeHead(200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="orders.csv"',
    });
    res.end(csv);
  }
}

function parseXlsxRecords(buffer) {
  const wb = XLSX.read(buffer, { type: 'buffer' });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1 });
  if (rows.length < 2) return [];

  const headers = rows[0].map(h => String(h || '').trim());

  // If already structured (has 货号 column), return as records directly
  if (headers.includes('货号')) {
    return rows.slice(1).map(row => ({
      _direct: true,
      日期: String(row[headers.indexOf('日期')] || ''),
      客户: String(row[headers.indexOf('客户')] || ''),
      货号: String(row[headers.indexOf('货号')] || ''),
      数量: String(row[headers.indexOf('数量')] || '1'),
      单价: String(row[headers.indexOf('单价')] || ''),
      合计: String(row[headers.indexOf('合计')] || ''),
    }));
  }

  // Otherwise treat as OCR export format (has text column)
  const textIdx = headers.findIndex(h => h === 'text' || h === '消息内容');
  if (textIdx === -1) return [];

  const csvLines = ['timestamp,sender,type,text,confidence'];
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const ts = String(row[0] || '');
    const sender = String(row[1] || '');
    const type = String(row[2] || 'message');
    const text = String(row[textIdx] || '');
    csvLines.push(`${ts},"${sender}","${type}","${text.replace(/"/g, '""')}",0.95`);
  }
  return parseOcrCsv(csvLines.join('\n'));
}

function csvEscape(v) {
  if (/[,"\n]/.test(v)) return '"' + v.replace(/"/g, '""') + '"';
  return v;
}

// --- multipart parser ---

function parseMultipart(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      const buffer = Buffer.concat(chunks);
      const contentType = req.headers['content-type'] || '';
      const m = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/);
      if (!m) { resolve({ fields: {}, files: {} }); return; }
      const boundary = m[1] || m[2];
      const result = { fields: {}, files: {} };
      const parts = buffer.toString('binary').split('--' + boundary);
      for (const part of parts) {
        if (part === '--\r\n' || part === '--' || part.trim() === '') continue;
        const headerEnd = part.indexOf('\r\n\r\n');
        if (headerEnd === -1) continue;
        const headerStr = part.slice(0, headerEnd);
        const bodyStart = headerEnd + 4;
        let bodyEnd = part.length;
        if (part.endsWith('\r\n')) bodyEnd -= 2;
        const body = part.slice(bodyStart, bodyEnd);
        const nameMatch = headerStr.match(/name="([^"]+)"/);
        const filenameMatch = headerStr.match(/filename="([^"]+)"/);
        if (filenameMatch) {
          result.files[nameMatch ? nameMatch[1] : 'file'] = {
            filename: filenameMatch[1],
            buffer: Buffer.from(body, 'binary'),
          };
        } else if (nameMatch) {
          result.fields[nameMatch[1]] = body;
        }
      }
      resolve(result);
    });
    req.on('error', reject);
  });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf-8')));
    req.on('error', reject);
  });
}

server.listen(PORT, '0.0.0.0', () => {
  console.log(`wechat-order-parser UI: http://0.0.0.0:${PORT}`);
});