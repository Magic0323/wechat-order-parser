#!/usr/bin/env node
/**
 * WeChat Order Parser
 * Read wechat-ocr exported CSV → parse order text → output table (CSV + XLSX + HTML)
 *
 * Usage:
 *   node src/index.js <input.csv> [output-name]
 *
 * Example:
 *   node src/index.js ../wechat-ocr/output/ERP测试-2026-06-25.csv
 */

const fs = require('fs');
const path = require('path');
const { parseOcrCsv } = require('./csv-reader');
const { parseOrderText } = require('./parser');
const { parseWithLLM } = require('./llm');
const { output } = require('./output');

const INPUT_DIR = path.join(__dirname, '..', 'input');
const OUTPUT_DIR = path.join(__dirname, '..', 'output');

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
  return Object.values(merged);
}

async function main() {
  const arg = process.argv[2];
  if (!arg || arg === '--help' || arg === '-h') {
    console.log('Usage: node src/index.js <input.csv> [output-name]');
    console.log('       node src/index.js                (auto-picks latest CSV from input/)');
    process.exit(arg ? 0 : 1);
  }

  const inputPath = path.resolve(arg);
  if (!fs.existsSync(inputPath)) {
    console.error('File not found: ' + inputPath);
    process.exit(1);
  }

  const rawCsv = fs.readFileSync(inputPath, 'utf-8');

  // Parse wechat-ocr CSV
  // Format: timestamp,sender,type,text,confidence
  // Multiline fields are quoted.
  const records = parseOcrCsv(rawCsv);

  console.log('Input records: ' + records.length);

  // Parse order text from each record
  const allRows = [];
  const unparsedLines = [];  // { date, sender, line }
  for (const rec of records) {
    const date = rec.timestamp.slice(0, 10);        // "2026-06-25"
    const sender = rec.sender;
    const result = parseOrderText(rec.text);
    for (const e of result.entries) {
      if (!e.货号) continue;                        // skip person-only lines
      e.日期 = date;
      e.客户 = sender || '';
      allRows.push(e);
    }
    for (const line of result.unparsed) {
      unparsedLines.push({ date, sender, line });
    }
  }

  // LLM fallback for lines that regex rules couldn't parse
  if (unparsedLines.length > 0) {
    console.log(`Unparsed lines: ${unparsedLines.length} — trying LLM fallback...`);
    const llmEntries = await parseWithLLM(unparsedLines.map(u => u.line));
    if (llmEntries.length > 0) {
      for (const e of llmEntries) {
        if (!e.货号) continue;
        e.日期 = unparsedLines[0].date;
        e.客户 = unparsedLines[0].sender || '';
        allRows.push(e);
      }
      console.log(`LLM recovered: ${llmEntries.length} entries`);
    }
  }

  // Merge by (日期, 客户, 货号)
  const merged = mergeRows(allRows);

  // Sort: date desc, then customer, then product code
  merged.sort((a, b) => {
    if (a.日期 !== b.日期) return b.日期.localeCompare(a.日期);
    if (a.客户 !== b.客户) return (a.客户 || '').localeCompare(b.客户 || '');
    return (a.货号 || '').localeCompare(b.货号 || '');
  });

  console.log('Parsed rows: ' + merged.length);

  const baseName = process.argv[3] ||
    path.basename(inputPath, path.extname(inputPath)).replace(/[\\/:*?"<>|]/g, '_') + '-parsed';

  const result = output(merged, OUTPUT_DIR, baseName);
  console.log('Output:');
  console.log('  CSV : ' + result.csv + ' (' + merged.length + ' rows)');
  console.log('  XLSX: ' + result.xlsx);
  console.log('  HTML: ' + result.html);

  // Summary
  const customers = new Set(merged.map(r => r.客户).filter(Boolean));
  console.log('Customers: ' + (customers.size > 0 ? [...customers].join(', ') : '(none)'));
}

main();
