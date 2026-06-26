/**
 * LLM fallback for lines that regex rules can't parse.
 * Uses Ollama with a local model (Qwen2.5-1.5B).
 *
 * Input:  raw text lines that parseLine() couldn't handle
 * Output: [{ 货号, 数量 }] — color and size suffix appended to code
 */

const SYSTEM_PROMPT = `Extract shoe order entries from Chinese text into a JSON array.
Each entry: code(product code with color suffix like "80533黑色", size suffix like "10111大码" appended to code), qty(default 1).

Examples:
"80533黑色41*1" → [{"code":"80533黑色","qty":1}]
"80521棕色43*1,40*1,小范" → [{"code":"80521棕色","qty":2}]
"1808黑色43,兴奋" → [{"code":"1808黑色","qty":1}]
"10111大码" → [{"code":"10111大码","qty":1}]
"80573卡其" → [{"code":"80573卡其","qty":1}]

Merge same product code entries by summing qty. Ignore numeric sizes (41, 42, 43). Append color names and size words (大码,小码,加大,加肥) to the code.
Ignore person names at the end of lines.

Reply ONLY with the JSON array.`;

/**
 * @param {string[]} lines - raw text lines that parser couldn't handle
 * @param {object} [opts]
 * @param {string} [opts.model] - Ollama model name
 * @param {string} [opts.host] - Ollama API host
 * @returns {Promise<Array<{货号:string, 数量:number}>>}
 */
async function parseWithLLM(lines, opts = {}) {
  if (!lines || lines.length === 0) return [];

  const host = opts.host || 'http://127.0.0.1:11434';
  const model = opts.model || 'qwen2.5:1.5b';

  const userMessage = lines.map((s, i) => `${i + 1}. ${s}`).join('\n');

  try {
    const resp = await fetch(`${host}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: userMessage },
        ],
        format: 'json',
        stream: false,
        options: { temperature: 0 },
      }),
    });

    if (!resp.ok) {
      const body = await resp.text().catch(() => '');
      throw new Error(`Ollama API error ${resp.status}: ${body.slice(0, 200)}`);
    }

    const data = await resp.json();
    const content = data.message?.content || '';

    let jsonStr = content.trim();
    const fenceMatch = jsonStr.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
    if (fenceMatch) jsonStr = fenceMatch[1];

    let parsed = JSON.parse(jsonStr);
    if (!Array.isArray(parsed)) {
      const inner = parsed.entries || parsed.orders || parsed.data || parsed.items || parsed.result;
      if (Array.isArray(inner)) parsed = inner;
      else if (typeof parsed === 'object' && parsed !== null && parsed.code) parsed = [parsed];
      else return [];
    }

    return parsed.map(e => ({
      货号: String(e.code || ''),
      数量: Math.max(1, parseInt(e.qty, 10) || 1),
    }));
  } catch (err) {
    console.error('[llm] parse failed:', err.message);
    return [];
  }
}

module.exports = { parseWithLLM };