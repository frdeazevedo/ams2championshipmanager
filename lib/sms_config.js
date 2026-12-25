'use strict';
// Reader/writer for the dedicated server's relaxed config format: JSON with // comments, optional commas,
// trailing commas and unquoted top-level keys (e.g. `version : 1` followed by `config : { ... }`).

function stripComments(text) {
  let out = '';
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      out += c;
      if (c === '\\') { out += text[++i] ?? ''; continue; }
      if (c === '"') inString = false;
      continue;
    }
    if (c === '"') { inString = true; out += c; continue; }
    if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      out += '\n';
      continue;
    }
    if (c === '#' && (i === 0 || text[i - 1] === '\n')) {
      while (i < text.length && text[i] !== '\n') i++;
      out += '\n';
      continue;
    }
    out += c;
  }
  return out;
}

// Tokenize, then re-emit as strict JSON: quote bare keys, insert missing commas, drop trailing commas.
function toStrictJson(text) {
  const tokens = [];
  const re = /\s*("(?:[^"\\]|\\.)*"|[{}\[\]:,]|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null|[A-Za-z_][A-Za-z0-9_]*)/gy;
  let m;
  let pos = 0;
  while ((m = re.exec(text)) !== null) {
    tokens.push(m[1]);
    pos = re.lastIndex;
  }
  if (text.slice(pos).trim() !== '') throw new Error('Unexpected content near: ' + text.slice(pos, pos + 40));

  const endsValue = (t) => t !== undefined && !'{[:,'.includes(t);
  const startsValue = (t) => t !== undefined && !'}]:,'.includes(t);
  const out = [];
  for (let i = 0; i < tokens.length; i++) {
    let t = tokens[i];
    const next = tokens[i + 1];
    if (/^[A-Za-z_]/.test(t) && !['true', 'false', 'null'].includes(t)) t = JSON.stringify(t);
    if (t === ',' && (next === '}' || next === ']' || next === undefined)) continue;
    out.push(t);
    // Two values (or a value and the next key) in a row without a comma, which the server's format allows
    if (endsValue(tokens[i]) && startsValue(next)) out.push(',');
  }
  let json = out.join('');
  if (!json.startsWith('{') || topLevelHasBareMembers(tokens)) json = '{' + json + '}';
  return json;
}

function topLevelHasBareMembers(tokens) {
  // A file like `version : 1 config : {...}` starts with key ':' rather than '{'
  return tokens.length > 1 && tokens[1] === ':';
}

function parse(text) {
  return JSON.parse(toStrictJson(stripComments(text)));
}

module.exports = { parse };
