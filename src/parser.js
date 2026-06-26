/**
 * Parse WeChat OCR order text into structured fields.
 *
 * Input:  "80533黑色41*1"
 *         "80521棕色43*1,40*1，小范"
 *         "80521棕色43*140*1，小范"   ← OCR merged across lines
 *         "1808黑色43，兴奋"           ← no *quantity → qty=1
 *         "10111大码"                  ← size suffix appended to code
 *
 * Output: [{ 货号, 数量 }]
 * Color and size suffix (大码/小码/加大/加肥) are appended to 货号.
 * Numeric sizes are discarded — quantities summed per product code.
 * Customer is set from OCR sender in index.js/server.js.
 */

// Common shoe colors — matched after the product code.
const COLORS = [
  '藏青色', '军绿色', '酒红色', '卡其色', '咖啡色', '深灰色', '浅灰色',
  '黑色', '白色', '灰色', '棕色', '红色', '蓝色', '绿色', '粉色',
  '紫色', '橙色', '黄色', '米色', '银色', '金色', '藏青', '军绿',
  '酒红', '卡其', '咖啡', '深灰', '浅灰',
];

const COLOR_RE = new RegExp('^(' + COLORS.join('|') + ')');

/**
 * @param {string} text  raw message text, may contain newlines
 * @returns {{ entries: Array<{货号:string, 数量:number}>, unparsed: string[] }}
 */
function parseOrderText(text) {
  const lines = text.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  let allEntries = [];
  const unparsed = [];
  for (const line of lines) {
    const entries = parseLine(line);
    if (entries.length === 0) {
      unparsed.push(line);
    } else {
      allEntries = allEntries.concat(entries);
    }
  }
  if (allEntries.length === 0) return { entries: [], unparsed };

  // Merge by 货号 within this message
  const merged = {};
  for (const e of allEntries) {
    if (merged[e.货号]) {
      merged[e.货号].数量 += e.数量;
    } else {
      merged[e.货号] = { 货号: e.货号, 数量: e.数量 };
    }
  }
  return { entries: Object.values(merged), unparsed };
}

/**
 * Parse a single line.
 * Patterns handled:
 *   "80533黑色41*1"       → [{货号:"80533黑色", 数量:1}]
 *   "80521棕色43*1,40*1"  → [{货号:"80521棕色", 数量:2}]
 *   "1808黑色43，兴奋"     → [{货号:"1808黑色", 数量:1}]
 *   "10111大码"            → [{货号:"10111大码", 数量:1}]
 *   "80573卡其"            → [{货号:"80573卡其", 数量:1}]
 */
function parseLine(line) {
  // Strip prefix "货号:" or "型号:" if present
  const cleaned = line.replace(/^(货号|型号|款号)[:：]\s*/i, '');

  // Match product code (3-5 digits)
  const head = cleaned.match(/^(\d{3,5})/);
  if (!head) return [];

  let code = head[1];
  let rest = cleaned.slice(head[0].length);

  // Check for size suffix right after code
  const bigMatch = rest.match(/^(大码|小码|加大|加肥)/);
  if (bigMatch) {
    code += bigMatch[1];
    rest = rest.slice(bigMatch[0].length);
  }

  // Try to match color
  const colorRaw = rest.match(/^([一-鿿]{1,3})/);
  if (colorRaw) {
    const colorMatch = colorRaw[1].match(COLOR_RE);
    if (colorMatch) {
      code += colorMatch[1];
      rest = rest.slice(colorMatch[0].length);
    }
  }

  // Strip trailing text after last comma, but only if it's not a size*qty pair
  let sizePart = rest;
  const lastComma = rest.match(/^(.*)[，,]\s*([^，,]+)$/);
  if (lastComma) {
    if (!/^\d{1,2}\*\d+$/.test(lastComma[2])) {
      sizePart = lastComma[1];
    }
  } else {
    // Try stripping trailing Chinese name separated by space
    sizePart = rest.replace(/\s+[一-鿿]{1,4}$/, '');
  }

  // Parse size*qty pairs — sum quantities, discard sizes
  const pairs = parseSizeQtyPairs(sizePart);
  if (pairs.length > 0) {
    const totalQty = pairs.reduce((sum, p) => sum + p.qty, 0);
    return [{ 货号: code, 数量: totalQty }];
  }

  // No size — just *qty? e.g. "28021黑色*1"
  const qtyOnly = sizePart.trim().match(/^\*(\d+)$/);
  if (qtyOnly) {
    return [{ 货号: code, 数量: parseInt(qtyOnly[1], 10) }];
  }

  // No size*qty pairs — check for bare size (qty=1)
  const sizeOnly = sizePart.trim().match(/^(\d{1,2})$/);
  if (sizeOnly) {
    return [{ 货号: code, 数量: 1 }];
  }

  // No size at all (just product code or product code + trailing person)
  if (!sizePart.trim()) {
    return [{ 货号: code, 数量: 1 }];
  }

  return [];
}

/**
 * Parse size*qty pairs from the middle segment of a line.
 *
 * Normal:     "43*1,40*1" → [{size:"43",qty:1}, {size:"40",qty:1}]
 * Single:     "41*1"      → [{size:"41",qty:1}]
 * Merged:     "43*140*1"  → [{size:"43",qty:1}, {size:"40",qty:1}]
 */
function parseSizeQtyPairs(str) {
  if (!str || !str.trim()) return [];

  // --- Comma-separated pairs ---
  if (/[,，]/.test(str)) {
    const pairs = [];
    for (const part of str.split(/[,，]/)) {
      const m = part.match(/^(\d{1,2})\*(\d+)$/);
      if (m) pairs.push({ size: m[1], qty: parseInt(m[2], 10) });
    }
    return pairs;
  }

  // --- Single pair ---
  const single = str.match(/^(\d{1,2})\*(\d+)$/);
  if (single) return [{ size: single[1], qty: parseInt(single[2], 10) }];

  // --- OCR-merged pairs: "43*140*1" (= "43*1" + "40*1") ---
  const sizeRe = /(\d{1,2})\*/g;
  const anchors = [];
  let sm;
  while ((sm = sizeRe.exec(str)) !== null) {
    anchors.push({ size: sm[1], pos: sm.index });
  }
  if (anchors.length < 2) return [];

  const pairs = [];
  for (let i = 0; i < anchors.length; i++) {
    const starEnd = anchors[i].pos + anchors[i].size.length + 1;
    const nextPos = (i + 1 < anchors.length) ? anchors[i + 1].pos : str.length;
    let qtyStr = str.slice(starEnd, nextPos);

    if (i + 1 < anchors.length && qtyStr.length > 1 && qtyStr.endsWith(anchors[i + 1].size)) {
      qtyStr = qtyStr.slice(0, qtyStr.length - anchors[i + 1].size.length) || '1';
    }

    const qty = parseInt(qtyStr, 10);
    if (!isNaN(qty) && qty > 0) pairs.push({ size: anchors[i].size, qty });
  }
  return pairs;
}

module.exports = { parseOrderText };