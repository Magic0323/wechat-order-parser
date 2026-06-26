/**
 * Parse wechat-ocr CSV content.
 * Records may span multiple lines (text field contains embedded newlines).
 * Strategy: split on timestamp markers; everything between two timestamps
 * belongs to the first record.
 */

/**
 * @param {string} raw - raw CSV text
 * @returns {Array<{timestamp:string, sender:string, type:string, text:string, confidence:string}>}
 */
function parseOcrCsv(raw) {
  const lines = raw.split(/\r?\n/);
  const records = [];
  let current = null;

  for (const line of lines) {
    if (!line.trim()) continue;

    if (/^\d{4}-\d{2}-\d{2}T/.test(line)) {
      if (current) records.push(current);
      current = parseRecordHeader(line);
    } else if (current) {
      const cleaned = line.replace(/^"|",[\d.]+$/g, '');
      current.text += '\n' + cleaned;
    }
  }
  if (current) records.push(current);

  return records;
}

function parseRecordHeader(line) {
  const m1 = line.match(/^([^,]+),("(?:[^"]|"")*"|[^,]*),("(?:[^"]|"")*"|[^,]*),"(.+)",([\d.]+)$/);
  if (m1) {
    return {
      timestamp: m1[1],
      sender: unquote(m1[2]),
      type: unquote(m1[3]),
      text: m1[4].replace(/""/g, '"'),
      confidence: m1[5],
    };
  }

  const m2 = line.match(/^([^,]+),("(?:[^"]|"")*"|[^,]*),("(?:[^"]|"")*"|[^,]*),"(.*)$/);
  if (m2) {
    return {
      timestamp: m2[1],
      sender: unquote(m2[2]),
      type: unquote(m2[3]),
      text: m2[4].replace(/""/g, '"'),
      confidence: '',
    };
  }

  return null;
}

function unquote(s) {
  if (s.length >= 2 && s[0] === '"' && s[s.length - 1] === '"') {
    return s.slice(1, -1).replace(/""/g, '"');
  }
  return s;
}

module.exports = { parseOcrCsv };