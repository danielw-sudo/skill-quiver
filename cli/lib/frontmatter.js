'use strict';

// Frontmatter parser for SKILL.md files.
//
// Deliberately a line-for-line port of the original Python parser in
// sync-manifest.sh (not a full YAML parser) so that skills.json stays
// byte-identical across the migration. Supported shapes:
//   key: value | key: "value" | key: [a, b] | key:\n  - a | key: >-\n  folded text

// Python str.splitlines() boundaries.
// Built from code points to keep raw line-terminator characters out of the source.
const CRLF = String.fromCharCode(13, 10);
const BREAK_CHARS = new Set([0x0a, 0x0b, 0x0c, 0x0d, 0x1c, 0x1d, 0x1e, 0x85, 0x2028, 0x2029]
  .map(c => String.fromCharCode(c)));

function splitlines(s) {
  if (s === '') return [];
  const parts = [];
  let cur = '';
  for (let i = 0; i < s.length; i++) {
    if (s.startsWith(CRLF, i)) {
      parts.push(cur);
      cur = '';
      i++;
    } else if (BREAK_CHARS.has(s[i])) {
      parts.push(cur);
      cur = '';
    } else {
      cur += s[i];
    }
  }
  parts.push(cur);
  if (parts[parts.length - 1] === '') parts.pop();
  return parts;
}

// Python str.strip(chars) for an explicit character set.
function stripChars(s, chars) {
  let start = 0;
  let end = s.length;
  while (start < end && chars.includes(s[start])) start++;
  while (end > start && chars.includes(s[end - 1])) end--;
  return s.slice(start, end);
}

const KEY_LINE = /^([\p{L}\p{N}_][\p{L}\p{N}_-]*):\s*(.*)$/u;

// Returns an object of fields, or {} if the text has no frontmatter.
function parseFrontmatter(text) {
  if (!text.startsWith('---')) return {};
  const end = text.indexOf('\n---', 3);
  if (end === -1) return {};
  const lines = splitlines(text.slice(3, end).trim());
  const result = {};
  let i = 0;
  while (i < lines.length) {
    const m = KEY_LINE.exec(lines[i]);
    if (!m) {
      i++;
      continue;
    }
    const key = m[1];
    let val = m[2].trim();

    if (val.startsWith('[')) {
      result[key] = stripChars(val, '[]')
        .split(',')
        .filter(x => x.trim())
        .map(x => stripChars(x.trim(), '"\''));
      i++;
      continue;
    }

    if (val === '') {
      const items = [];
      i++;
      while (i < lines.length && lines[i].startsWith('  - ')) {
        items.push(lines[i].slice(4).trim());
        i++;
      }
      result[key] = items;
      continue;
    }

    val = stripChars(val, '"\'').trim();
    if (val === '>-' || val === '>') {
      const parts = [];
      i++;
      while (i < lines.length && (lines[i].startsWith('  ') || lines[i] === '')) {
        parts.push(lines[i].trim());
        i++;
      }
      result[key] = parts.join(' ').trim();
      continue;
    }

    result[key] = val;
    i++;
  }
  return result;
}

module.exports = { parseFrontmatter, splitlines };
