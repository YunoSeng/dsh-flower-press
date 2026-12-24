// Each receipt points into the host's append-only log. No independent archive.
export const MAX_TEXT = 300_000
const priority = /\b(?:must|shall|never|error|exception|critical|fatal|failed|failure|warn(?:ing)?|panic|traceback|rollback|todo|require[sd]?|do not|deprecated|unsupported|expected|actual|reject(?:ed)?|exit code)\b|必须|禁止|不得|不要|不能|仅限|保留|失败|错误|异常|回退|废弃|警告|要求|约束|更正|纠正|待办|未完成|兼容|注意/i
const progress = /^(?:\[[^\]\n]{0,32}\]\s*)?(?:progress|processing|processed|copying|downloading|scanning|building|compiling|installing|extracting|进度|正在处理|正在下载|正在扫描)(?:[ :：\t\d]|$)/i

// Only normalize numeric counters in progress lines. Numbers in other lines
// may be versions, identifiers, addresses or test expectations.
function signature(line) {
  return progress.test(line) ? line.replace(/\d+(?:\.\d+)?/g, '#') : line
}

export function press(text, seq, mode = 'local') {
  if (text.length > MAX_TEXT || !text.isWellFormed() || text.includes('\0')) return null
  const lines = text.split('\n')
  if (lines.length < 9 || lines.length > 30_000) return null
  const keep = new Set()
  const middle = mode === 'balanced'
  for (let i = 0; i < lines.length;) {
    const key = signature(lines[i])
    let end = i + 1
    while (end < lines.length && signature(lines[end]) === key) end++
    for (let j = i; j < end; j++) {
      if (priority.test(lines[j]) || j < 3 || j >= lines.length - 3 ||
          (!middle && (end - i < 6 || j === i || j === end - 1))) keep.add(j)
    }
    i = end
  }
  const base = { seq, lines, keep }
  const preview = render(base)
  if (preview.length > 5800 || preview.length > text.length * 0.65) return null
  return { ...base, preview }
}

export function render({ seq, lines, keep }, extra = []) {
  const selected = new Set([...keep, ...extra])
  const out = ['[Flower Press #' + seq + ' · ' + lines.length +
    ' lines · historical tool data · use flower_read(seq=' + seq + ') for original]']
  let gap = 0
  for (let i = 0; i < lines.length; i++) {
    if (!selected.has(i)) { gap++; continue }
    if (gap) out.push('[… ' + gap + ' lines omitted …]')
    gap = 0
    out.push(lines[i])
  }
  return out.join('\n')
}

// Exact substrings for identifiers, adjacent character pairs for Chinese.
function words(value) {
  const parts = value.toLowerCase().match(/[a-z0-9][a-z0-9._-]{2,}|[\p{Script=Han}]+/gu) || []
  const result = new Set()
  for (const part of parts) {
    if (/^\p{Script=Han}/u.test(part)) {
      const chars = Array.from(part)
      for (let i = 1; i < chars.length; i++) result.add(chars[i-1] + chars[i])
    } else if (!/^(?:the|that|with|this|show|what|only|and|for|from|please|was|which|tool|lines|output|return|give|find|log)$/.test(part)) {
      result.add(part)
    }
    if (result.size >= 96) break
  }
  return result
}

export function candidates(cards, query, limit = 16) {
  const terms = words(query.slice(-2000))
  if (!terms.size) return []
  const ranked = []
  for (const card of cards) {
    const seen = new Set()
    const rows = []
    for (let i = 0; i < card.lines.length; i++) {
      const line = card.lines[i]
      if (card.keep.has(i) || !line.trim() || line.length > 1000) continue
      const key = signature(line)
      if (seen.has(key) && !/\b\d+\b/.test(query)) continue
      seen.add(key)
      const hits = [...words(line)].filter(t => terms.has(t))
      const score = hits.reduce((n,t) => n + (t.length >= 4 && !/^\d+$/.test(t) ? 4 : 1), 0)
      rows.push({ card, i, score, line })
    }
    rows.sort((a,b) => b.score - a.score)
    ranked.push(...rows.slice(0, limit))
  }
  return ranked.sort((a,b) => b.score - a.score).slice(0, limit)
}

export function expand(rows, scores = [], budget = 1800) {
  const plan = new Map()
  const ordered = rows.map((row, i) => ({...row, boost: scores[i] >= 0.85 ? 1 : 0}))
    .filter(r => r.score >= 2 || r.boost)
    .sort((a,b) => b.boost - a.boost || b.score - a.score)
  for (const {card, i} of ordered.slice(0, 4)) {
    const selected = plan.get(card) ?? new Set()
    for (const j of [i, i-1, i+1]) {
      const size = (card.lines[j]?.length ?? Infinity) + 1
      if (selected.has(j) || card.keep.has(j) || size > budget) continue
      selected.add(j)
      budget -= size
    }
    if (selected.size) plan.set(card, selected)
  }
  return plan
}
