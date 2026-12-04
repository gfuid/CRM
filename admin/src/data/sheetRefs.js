/**
 * Sheet view of a calculator: formulas are SAVED with box names (e.g. price_kg * 1000) so they keep working when
 * rows move, and SHOWN like Google Sheets with cell references (=B5 * 1000), where row n of the calculator is B{n}.
 *
 *   toSheetFormula('price_kg * 1000 / fx', rows)   -> '=B5 * 1000 / fx'
 *   fromSheetFormula('=B5 * 1000 / fx', rows)      -> 'price_kg * 1000 / fx'
 *
 * R5 (the older row-number style) is read as B5 too. fx and function names (SUM, ROUND…) are left alone.
 */

const IDENT = /[A-Za-z_][A-Za-z0-9_]*/g;
const CELL = /^[Bb](\d+)$/;
const ROWREF = /^[Rr](\d+)$/;

/** Replace every name in a formula (not function calls) using fn(name) -> replacement or null to keep. */
const mapNames = (text, fn) => String(text || '').replace(IDENT, (name, at, all) => {
  const before = at > 0 ? all[at - 1] : '';
  if (/[0-9.]/.test(before)) return name; // part of a number such as 2.5e (not a name)
  const after = all.slice(at + name.length).match(/^\s*\(/);
  if (after) return name; // SUM( ROUND( IF(
  const out = fn(name);
  return out === null || out === undefined ? name : out;
});

export const cellName = (index) => `B${index + 1}`;

/** Saved formula -> what the sheet shows ("=B5 * 1000"). */
export const toSheetFormula = (formula, rows = []) => {
  const index = new Map(rows.map((r, i) => [r.key, i]));
  const text = mapNames(formula, (name) => {
    if (index.has(name)) return cellName(index.get(name));
    const m = ROWREF.exec(name);
    if (m && rows[Number(m[1]) - 1]) return `B${Number(m[1])}`;
    return null;
  }).trim();
  return text ? `=${text}` : '=';
};

/** What was typed in the sheet ("=B5 * 1000") -> saved formula with box names. */
export const fromSheetFormula = (text, rows = []) => mapNames(String(text || '').trim().replace(/^=/, ''), (name) => {
  const m = CELL.exec(name) || ROWREF.exec(name);
  if (!m) return null;
  const row = rows[Number(m[1]) - 1];
  return row && row.key ? row.key : null; // an empty or missing row stays B9 and the check names it
}).trim();

/** Rename a box everywhere it is used in formulas (when its name changes). */
export const renameInFormulas = (rows = [], oldKey, newKey) => {
  if (!oldKey || !newKey || oldKey === newKey) return rows;
  return rows.map((r) => (r.kind === 'formula' && r.formula
    ? { ...r, formula: mapNames(r.formula, (name) => (name === oldKey ? newKey : null)) }
    : r));
};

/** Insert a reference (or any text) into `text` at the caret, adding a space only when needed. */
export const insertAt = (text, caret, piece) => {
  const s = String(text || '');
  const at = Math.max(0, Math.min(caret ?? s.length, s.length));
  const before = s.slice(0, at);
  const after = s.slice(at);
  // A space after a name / number / ")" and after a spaced operator ("B1 *"), none after "(" "=" or "B1*"
  const glue = /[A-Za-z0-9_)%]$/.test(before) || /\s[+\-*/^<>]$/.test(before) ? ' ' : '';
  return { text: `${before}${glue}${piece}${after}`, caret: (before + glue + piece).length };
};
