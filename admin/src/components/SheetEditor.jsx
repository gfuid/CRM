import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { GripVertical, Plus, Trash2, ArrowUpToLine, ArrowDownToLine, Info, X } from 'lucide-react';
import { evaluateCalculator, makeKey, currencyOf, FUNCTION_NAMES, WEIGHT_UNITS } from '../data/formula';
import { toSheetFormula, fromSheetFormula, renameInFormulas, insertAt, cellName } from '../data/sheetRefs';

/*
 * Google-Sheets-like editor for a calculator.
 *   Column A = the name of the row (Particulars), column B = its value:
 *     empty or a number  -> a box people fill in (blue)
 *     starts with "="    -> a formula, like =B3 * 1000 + B5 (green, shows the result)
 *   The formula bar at the top edits the selected cell. While a formula is being typed, clicking another cell
 *   adds its reference (B4). Rows can be dragged by their number to move them; formulas keep pointing at the
 *   same rows because they are saved with box names (see data/sheetRefs.js).
 */

const KIND_LABELS = { number: 'Input box', select: 'Dropdown', formula: 'Formula', heading: 'Heading', currency: 'Currency', rate: 'Exchange rate' };
/** Exchange rate with 6 significant digits (1 VND = 0.00353589 INR, not 0). */
const fmtRate = (v) => (v ? Number(v).toLocaleString('en-US', { maximumSignificantDigits: 6 }) : '');
const fmt = (v, d = 2) => (v === null || v === undefined ? '' : Number(v).toLocaleString('en-US', { maximumFractionDigits: d }));
const small = 'px-2 py-1 text-[11px] bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500';

const newRow = (kind, rows, at) => {
  // The first currency box is the local one (values typed are in it), the second the quote one (results)
  const role = kind === 'currency' ? (rows.some((r) => r.kind === 'currency' && (r.role || 'local') === 'local') ? 'quote' : 'local') : '';
  const label = kind === 'heading' ? 'Section title' : kind === 'formula' ? 'Result' : kind === 'select' ? 'Choose'
    : kind === 'currency' ? (role === 'quote' ? 'Quote in currency' : 'Local value in currency') : kind === 'rate' ? 'Exchange rate' : `Row ${at + 1}`;
  const key = makeKey(kind === 'currency' ? `${role} currency` : label, rows.map((r) => r.key));
  return {
    key, label, kind, unit: '', hint: '', _autoKey: kind !== 'currency',
    ...(kind === 'currency' ? { role, default: role === 'quote' ? 'USD' : 'INR' } : {}),
    ...(kind === 'number' ? { default: '' } : {}),
    ...(kind === 'formula' ? { formula: '', highlight: false, decimals: 2 } : {}),
    ...(kind === 'select' ? { options: [{ label: 'Option 1', value: 1 }], default: 1 } : {}),
  };
};

/** Text of a cell as typed (what the formula bar shows). */
const cellText = (row, col, rows) => {
  if (!row) return '';
  if (col === 'A') return row.label || '';
  if (row.kind === 'formula') return toSheetFormula(row.formula, rows);
  if (row.kind === 'number') return row.default === undefined || row.default === null ? '' : String(row.default);
  return '';
};
const editable = (row, col) => Boolean(row) && (col === 'A' || row.kind === 'number' || row.kind === 'formula');

export default function SheetEditor({ rows, setRows, fx, currencyPick: CurrencyPick }) {
  const [sel, setSel] = useState({ r: 0, c: 'B' });
  const [editing, setEditing] = useState(null); // 'cell' | 'bar' | null
  const [draft, setDraft] = useState('');
  const [dragFrom, setDragFrom] = useState(null);
  const [dragOver, setDragOver] = useState(null);
  const barRef = useRef(null);
  const cellRef = useRef(null);
  const gridRef = useRef(null);
  const caretRef = useRef(null);
  const editingRef = useRef(null); // the cell being typed in, so a late blur never saves twice

  const row = rows[sel.r];
  const hasCurrency = rows.some((r) => r.kind === 'currency');
  const { values, errors } = useMemo(() => evaluateCalculator(rows, {}, { fx: fx || undefined }), [rows, fx]);
  const cur = currencyOf(rows, {});
  const formulaMode = editing && sel.c === 'B' && draft.trim().startsWith('=');

  // keep the selection inside the sheet
  useEffect(() => { if (sel.r > rows.length - 1) setSel({ r: Math.max(0, rows.length - 1), c: sel.c }); }, [rows.length, sel.r, sel.c]);

  const update = (i, patch) => setRows((list) => list.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  /** Save what was typed into the selected cell. */
  const commit = (text = draft) => {
    const target = editingRef.current;
    if (!target) { setEditing(null); return; }
    editingRef.current = null;
    const { r: i, c } = target;
    const r = rows[i];
    if (!r) { setEditing(null); return; }
    if (c === 'A') {
      const label = text;
      if (r._autoKey !== false) {
        const key = makeKey(label || `row ${i + 1}`, rows.filter((_, j) => j !== i).map((x) => x.key));
        setRows((list) => renameInFormulas(list, r.key, key).map((x, j) => (j === i ? { ...x, label, key } : x)));
      } else update(i, { label });
    } else if (r.kind === 'number' || r.kind === 'formula') {
      const t = String(text).trim();
      if (t.startsWith('=')) update(i, { kind: 'formula', formula: fromSheetFormula(t, rows), decimals: r.decimals ?? 2, highlight: Boolean(r.highlight) });
      else update(i, { kind: 'number', formula: undefined, default: t === '' ? '' : (Number.isFinite(Number(t)) ? Number(t) : r.default ?? '') });
    }
    setEditing(null);
  };
  const cancel = () => { editingRef.current = null; setEditing(null); setDraft(cellText(row, sel.c, rows)); gridRef.current?.focus(); };

  const select = (i, c) => {
    if (editing) commit();
    setSel({ r: i, c });
    setDraft(cellText(rows[i], c, rows));
  };
  // keep the bar in step with the selection when not typing
  useEffect(() => { if (!editing) setDraft(cellText(row, sel.c, rows)); }, [row, sel.c, rows, editing]);

  const startEdit = (where, seed) => {
    if (!editable(row, sel.c)) return;
    editingRef.current = { r: sel.r, c: sel.c };
    if (seed !== undefined) setDraft(seed);
    // A formula can be long: type it in the wide formula bar, which wraps
    const text = seed !== undefined ? seed : draft;
    setEditing(where === 'cell' && sel.c === 'B' && String(text).trim().startsWith('=') ? 'bar' : where);
  };
  // The formula bar grows with long formulas (up to 8 lines, then it scrolls)
  useLayoutEffect(() => {
    const el = barRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 168)}px`;
  });
  // Focus the cell / bar in the same frame, so fast typing after the first key is not lost
  useLayoutEffect(() => {
    if (!editing) return;
    const el = editing === 'bar' ? barRef.current : cellRef.current;
    if (el && document.activeElement !== el) { el.focus(); const n = el.value.length; el.setSelectionRange(n, n); }
  }, [editing]);

  /** While typing a formula, a click on a cell adds its reference instead of moving. */
  const onCellMouseDown = (e, i, c) => {
    if (formulaMode && c === 'B' && i !== sel.r) {
      e.preventDefault();
      const el = editing === 'bar' ? barRef.current : cellRef.current;
      const caret = el ? el.selectionStart : draft.length;
      const next = insertAt(draft, caret, cellName(i));
      setDraft(next.text);
      caretRef.current = next.caret;
      setTimeout(() => { if (el) { el.focus(); el.setSelectionRange(next.caret, next.caret); } }, 0);
    }
  };
  const addToFormula = (piece) => {
    if (!formulaMode) return;
    const el = editing === 'bar' ? barRef.current : cellRef.current;
    const next = insertAt(draft, el ? el.selectionStart : draft.length, piece);
    setDraft(next.text);
    setTimeout(() => { if (el) { el.focus(); el.setSelectionRange(next.caret, next.caret); } }, 0);
  };

  const onEditKey = (e) => {
    if (e.key === 'Enter') { e.preventDefault(); commit(); setSel((s) => ({ r: Math.min(rows.length - 1, s.r + 1), c: s.c })); gridRef.current?.focus(); }
    else if (e.key === 'Escape') { e.preventDefault(); cancel(); }
    else if (e.key === 'Tab') { e.preventDefault(); commit(); setSel((s) => ({ ...s, c: s.c === 'A' ? 'B' : 'A' })); gridRef.current?.focus(); }
  };
  const onGridKey = (e) => {
    if (editing) return;
    const move = (dr, dc) => { e.preventDefault(); setSel((s) => ({ r: Math.max(0, Math.min(rows.length - 1, s.r + dr)), c: dc ? (dc < 0 ? 'A' : 'B') : s.c })); };
    if (e.key === 'ArrowDown') move(1, 0);
    else if (e.key === 'ArrowUp') move(-1, 0);
    else if (e.key === 'ArrowLeft') move(0, -1);
    else if (e.key === 'ArrowRight' || e.key === 'Tab') move(0, 1);
    else if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); startEdit('cell', cellText(row, sel.c, rows)); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && row && sel.c === 'B' && (row.kind === 'number' || row.kind === 'formula')) { e.preventDefault(); update(sel.r, { kind: 'number', formula: undefined, default: '' }); }
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && editable(row, sel.c)) { e.preventDefault(); startEdit('cell', e.key); }
  };

  // ---- row actions ----
  const insertRow = (at, kind = 'number') => {
    setRows((list) => { const copy = [...list]; copy.splice(at, 0, newRow(kind, list, at)); return copy; });
    setSel({ r: at, c: 'A' });
    setTimeout(() => gridRef.current?.focus(), 0); // type straight away, like a sheet
  };
  const removeRow = (i) => {
    const r = rows[i];
    const used = rows.some((x, j) => j !== i && x.kind === 'formula' && new RegExp(`\\b${r.key}\\b`).test(x.formula || ''));
    if (used && !window.confirm(`Row ${i + 1} (${r.label}) is used in a formula. Delete it anyway?`)) return;
    setRows((list) => list.filter((_, j) => j !== i));
    setTimeout(() => gridRef.current?.focus(), 0);
  };
  const setKind = (i, kind) => {
    const r = rows[i];
    const patch = { kind };
    if (kind === 'formula') Object.assign(patch, { formula: r.formula || '', decimals: r.decimals ?? 2 });
    if (kind === 'number') Object.assign(patch, { default: typeof r.default === 'number' ? r.default : '' });
    if (kind === 'select' && !(r.options || []).length) Object.assign(patch, { options: [{ label: 'Option 1', value: 1 }], default: 1 });
    if (kind === 'currency') {
      const role = rows.some((x, j) => j !== i && x.kind === 'currency' && (x.role || 'local') === 'local') ? 'quote' : 'local';
      Object.assign(patch, { role, default: role === 'quote' ? 'USD' : 'INR' });
    }
    update(i, patch);
  };
  const drop = (to) => {
    if (dragFrom === null || dragFrom === to) { setDragFrom(null); setDragOver(null); return; }
    setRows((list) => { const copy = [...list]; const [moved] = copy.splice(dragFrom, 1); copy.splice(to, 0, moved); return copy; });
    setSel({ r: to, c: sel.c });
    setDragFrom(null); setDragOver(null);
  };

  // ---- drawing ----
  const bCell = (r, i) => {
    if (r.kind === 'heading') return <span className="text-slate-300"> </span>;
    if (r.kind === 'formula') {
      if (errors[r.key]) return <span className="text-[10px] font-semibold text-rose-700" title={errors[r.key]}>{/divide by 0|has no value/i.test(errors[r.key]) ? '—' : `⚠ ${errors[r.key]}`}</span>;
      return <span className="font-bold tabular-nums">{fmt(values[r.key], r.decimals ?? 2)}</span>;
    }
    if (r.kind === 'rate') {
      if (!cur.local || !cur.quote) return <span className="text-[10px] font-semibold text-rose-700">⚠ Add a Local and a Quote currency row</span>;
      return <span className="font-semibold tabular-nums">1 {cur.quote} = {fx ? fmtRate(fx) : '…'} {cur.local} <span className="text-[10px] font-normal text-slate-500">live</span></span>;
    }
    if (r.kind === 'select') return <span className="font-semibold">{((r.options || []).find((o) => String(o.value) === String(r.default)) || (r.options || [])[0] || {}).label || 'Choose'} ▾</span>;
    if (r.kind === 'currency') {
      // The quote row also shows today's rate: using this cell in a formula (=B9 / B3) divides by it
      const rate = r.role === 'quote' && cur.local && cur.quote ? (cur.local === cur.quote ? 1 : fx) : null;
      // Pick the currency right here (not only in Row settings); while typing a formula a click adds the cell instead
      if (CurrencyPick && !formulaMode) {
        return (
          <span className="flex items-center justify-end gap-1" title="In a formula this cell means today's exchange rate (same as fx)" data-sheet-currency={r.role || 'local'}>
            <span onMouseDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
              <CurrencyPick value={r.default || (r.role === 'quote' ? 'USD' : 'INR')} onChange={(v) => update(i, { default: v })} label={`${r.role === 'quote' ? 'Quote' : 'Local'} currency`} className="bg-white border border-amber-300 rounded px-1 py-0.5 text-[11px] font-semibold cursor-pointer max-w-[7.5rem]" />
            </span>
            <span className="text-[10px] font-normal text-slate-500">{r.role === 'quote' ? 'quote' : 'local'}</span>
            {rate ? <span className="text-[10px] font-normal text-amber-800 tabular-nums whitespace-nowrap">= {fmtRate(rate)} {cur.local}</span> : null}
            {r.role === 'quote' && cur.local && cur.quote && cur.local !== cur.quote && !fx ? <span className="text-[10px] font-semibold text-rose-700 whitespace-nowrap" data-sheet-no-rate>no rate for {cur.quote}→{cur.local}</span> : null}
          </span>
        );
      }
      return (
        <span className="font-semibold" title="In a formula this cell means today's exchange rate (same as fx)">
          {r.default || (r.role === 'quote' ? 'USD' : 'INR')} ▾ <span className="text-[10px] font-normal text-slate-500">{r.role === 'quote' ? 'quote' : 'local'}</span>
          {rate ? <span className="ml-1 text-[10px] font-normal text-amber-800 tabular-nums">= {fmtRate(rate)} {cur.local}</span> : null}
        </span>
      );
    }
    const num = <span className="tabular-nums">{r.default === '' || r.default === undefined ? '' : fmt(r.default, 6)}</span>;
    if (r.kind !== 'number' || formulaMode) return num;
    // The unit dropdown only shows on the row you are on, or where a unit is already chosen (less clutter)
    if (!r.measure && sel.r !== i) return num;
    // Weight unit right in the cell: people in the CRM then get a MT / Kg / Quintal / Lbs dropdown here,
    // and their value is changed to this unit before the formulas run
    const unitVal = r.measure ? `${r.measure}:${r.base_unit || 'MT'}` : '';
    return (
      <span className="flex items-center justify-end gap-1.5">
        {num}
        <span onMouseDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
          <select
            value={unitVal}
            aria-label={`${r.label || 'Row'} unit`}
            title="Weight unit: people can then type this value in MT, Kg, Quintal or Lbs"
            onChange={(e) => { const [m, u] = e.target.value.split(':'); update(i, m ? { measure: m, base_unit: u } : { measure: undefined, base_unit: undefined }); }}
            className={`rounded px-1 py-0.5 text-[11px] cursor-pointer border ${r.measure ? 'bg-white border-blue-300 font-semibold text-slate-800' : 'bg-transparent border-slate-300 text-slate-400'}`}
            data-sheet-cell-unit={r.key}
          >
            <option value="">unit ▾</option>
            <optgroup label="Weight">
              {WEIGHT_UNITS.map((u) => <option key={`w${u.code}`} value={`weight:${u.code}`}>{u.label}</option>)}
            </optgroup>
            <optgroup label="Price per weight">
              {WEIGHT_UNITS.map((u) => <option key={`p${u.code}`} value={`per_weight:${u.code}`}>per {u.label}</option>)}
            </optgroup>
          </select>
        </span>
      </span>
    );
  };
  const bBg = (r) => (r.kind === 'formula' ? (errors[r.key] && !/divide by 0|has no value/i.test(errors[r.key]) ? 'bg-rose-50' : 'bg-[#d9ead3]') : r.kind === 'heading' ? 'bg-slate-100' : r.kind === 'currency' || r.kind === 'rate' ? 'bg-amber-50' : 'bg-[#dbe7fb]');

  const barDisabled = !editable(row, sel.c);
  const barValue = editing ? draft : cellText(row, sel.c, rows);

  return (
    <div className="rounded-xl border border-slate-300 bg-white overflow-hidden" data-sheet-editor>
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-1.5 px-2 py-1.5 border-b border-slate-200 bg-slate-50 text-[11px]">
        <span className="font-bold text-slate-500 mr-1">Row {row ? sel.r + 1 : '—'}:</span>
        <select value={row ? row.kind : ''} disabled={!row} onChange={(e) => setKind(sel.r, e.target.value)} className={small} aria-label="Row type" data-sheet-kind>
          {Object.entries(KIND_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <button type="button" onClick={() => insertRow(row ? sel.r : 0)} className="px-2 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-50 cursor-pointer flex items-center gap-1" title="Insert a row above"><ArrowUpToLine size={12} /> Row above</button>
        <button type="button" onClick={() => insertRow(row ? sel.r + 1 : rows.length)} className="px-2 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-50 cursor-pointer flex items-center gap-1" title="Insert a row below" data-sheet-add-below><ArrowDownToLine size={12} /> Row below</button>
        <button type="button" disabled={!row} onClick={() => removeRow(sel.r)} className="px-2 py-1 rounded-md border border-rose-200 bg-white text-rose-600 hover:bg-rose-50 cursor-pointer flex items-center gap-1 disabled:opacity-40"><Trash2 size={12} /> Delete row</button>
        {row && row.kind === 'formula' && (
          <>
            <label className="flex items-center gap-1 ml-1 cursor-pointer"><input type="checkbox" checked={Boolean(row.highlight)} onChange={(e) => update(sel.r, { highlight: e.target.checked })} /> Main result</label>
            <label className="flex items-center gap-1">Decimals <input type="number" min={0} max={6} value={row.decimals ?? 2} onChange={(e) => update(sel.r, { decimals: Number(e.target.value) })} className={`${small} w-12`} /></label>
          </>
        )}
      </div>

      {/* Formula bar */}
      <div className="flex items-stretch border-b border-slate-300 text-xs">
        <div className="w-14 shrink-0 flex items-center justify-center border-r border-slate-300 font-mono font-bold text-slate-600 bg-slate-50" data-sheet-namebox>{row ? `${sel.c}${sel.r + 1}` : ''}</div>
        <div className="px-2 flex items-center border-r border-slate-300 italic font-serif text-slate-500 select-none">fx</div>
        <textarea
          ref={barRef}
          rows={1}
          value={barValue}
          disabled={barDisabled}
          onFocus={() => { if (!editing) { editingRef.current = { r: sel.r, c: sel.c }; setEditing('bar'); setDraft(cellText(row, sel.c, rows)); } }}
          onChange={(e) => { if (!editingRef.current) editingRef.current = { r: sel.r, c: sel.c }; setEditing('bar'); setDraft(e.target.value); }}
          onKeyDown={onEditKey}
          onBlur={() => { if (editing === 'bar') setTimeout(() => { if (document.activeElement !== barRef.current && document.activeElement !== cellRef.current) commit(); }, 120); }}
          placeholder={barDisabled ? (row && row.kind === 'heading' ? 'A heading has no value' : row && row.kind === 'rate' ? 'The live exchange rate: people see it here, and formulas can use this cell like fx' : row ? 'Set it in Row settings below' : '') : sel.c === 'A' ? 'Name of the row' : 'A number, or = to start a formula, e.g. =B3*1000'}
          className="flex-1 px-2 py-1.5 font-mono leading-5 resize-none overflow-y-auto [overflow-wrap:anywhere] focus:outline-none disabled:bg-slate-50 disabled:text-slate-400"
          style={{ maxHeight: '10.5rem' }}
          aria-label="Formula bar"
          data-sheet-bar
        />
      </div>

      {/* Formula helpers */}
      {formulaMode && (
        <div className="flex flex-wrap items-center gap-1 px-2 py-1 border-b border-slate-200 bg-indigo-50/60 text-[10px]" data-sheet-helpers>
          <span className="text-slate-600 mr-1">Click a cell to add it, or:</span>
          {['+', '-', '*', '/', '(', ')', '%'].map((op) => <button key={op} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => addToFormula(op)} className="px-1.5 py-0.5 rounded bg-white border border-slate-200 font-mono cursor-pointer">{op}</button>)}
          {hasCurrency && <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => addToFormula('fx')} className="px-1.5 py-0.5 rounded bg-amber-100 border border-amber-200 font-mono font-bold cursor-pointer" title="Today's exchange rate (local currency for 1 quote currency)">fx</button>}
          {['SUM(', 'ROUND(', 'IF(', 'MAX(', 'MIN('].map((f) => <button key={f} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => addToFormula(f)} className="px-1.5 py-0.5 rounded bg-white border border-slate-200 font-mono cursor-pointer">{f}</button>)}
        </div>
      )}

      {/* Grid */}
      <div ref={gridRef} tabIndex={0} onKeyDown={onGridKey} className="overflow-auto max-h-[60vh] focus:outline-none" data-sheet-grid>
        <table className="w-full table-fixed border-collapse text-xs select-none">
          <thead className="sticky top-0 z-10">
            <tr className="bg-slate-100 text-slate-500">
              <th className="w-12 border border-slate-300" />
              <th className="border border-slate-300 font-semibold py-1">A <span className="font-normal text-slate-400">· Particulars</span></th>
              <th className="border border-slate-300 font-semibold py-1 w-[42%]">B <span className="font-normal text-slate-400">· Value / formula</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const isSel = (c) => sel.r === i && sel.c === c;
              const ring = (c) => (isSel(c) ? 'outline outline-2 -outline-offset-2 outline-indigo-600' : '');
              const refHint = formulaMode && i !== sel.r ? 'cursor-copy hover:outline hover:outline-1 hover:outline-indigo-400' : 'cursor-cell';
              return (
                <tr key={r.key || i} className={`${dragOver === i ? 'border-t-2 border-t-indigo-500' : ''}`}
                  onDragOver={(e) => { if (dragFrom !== null) { e.preventDefault(); setDragOver(i); } }}
                  onDrop={(e) => { e.preventDefault(); drop(i); }}
                  data-sheet-row={i + 1}>
                  <td className={`border border-slate-300 text-center text-slate-500 bg-slate-50 ${sel.r === i ? 'bg-indigo-100 text-indigo-700 font-bold' : ''}`}
                    draggable onDragStart={(e) => { setDragFrom(i); e.dataTransfer.effectAllowed = 'move'; }} onDragEnd={() => { setDragFrom(null); setDragOver(null); }}
                    title="Drag to move this row">
                    <span className="inline-flex items-center gap-0.5 cursor-grab"><GripVertical size={10} className="text-slate-300" />{i + 1}</span>
                  </td>
                  <td colSpan={r.kind === 'heading' ? 2 : 1}
                    className={`border border-slate-300 px-2 py-1 ${r.kind === 'heading' ? 'bg-slate-100 font-black' : r.highlight ? 'font-bold' : ''} ${ring('A')} cursor-cell`}
                    onMouseDown={(e) => onCellMouseDown(e, i, 'A')}
                    onClick={() => { if (!(formulaMode && i !== sel.r)) select(i, 'A'); }}
                    onDoubleClick={() => { select(i, 'A'); setTimeout(() => startEdit('cell', r.label || ''), 0); }}>
                    {editing === 'cell' && isSel('A') ? (
                      <input ref={cellRef} value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={onEditKey} onBlur={() => setTimeout(() => { if (document.activeElement !== barRef.current && document.activeElement !== cellRef.current) commit(); }, 120)} className="w-full bg-white px-1 -mx-1 font-semibold focus:outline-none" aria-label={`A${i + 1}`} />
                    ) : (
                      <span>{r.label || <span className="text-slate-300">Name…</span>}{r.unit ? <span className="text-[10px] text-slate-400"> ({r.unit})</span> : null}{r.hint ? <span className="block text-[10px] text-slate-400 font-normal">{r.hint}</span> : null}</span>
                    )}
                  </td>
                  {r.kind !== 'heading' && (
                    <td className={`border border-slate-300 px-2 py-1 text-right ${bBg(r)} ${ring('B')} ${refHint}`}
                      onMouseDown={(e) => onCellMouseDown(e, i, 'B')}
                      onClick={() => { if (!(formulaMode && i !== sel.r)) select(i, 'B'); }}
                      onDoubleClick={() => { select(i, 'B'); if (r.kind === 'number' || r.kind === 'formula') setTimeout(() => startEdit('cell', cellText(r, 'B', rows)), 0); }}
                      data-sheet-cell={`B${i + 1}`}>
                      {editing === 'cell' && isSel('B') ? (
                        <input ref={cellRef} value={draft} onChange={(e) => { setDraft(e.target.value); if (e.target.value.trim().startsWith('=')) setEditing('bar'); }} onKeyDown={onEditKey} onBlur={() => setTimeout(() => { if (document.activeElement !== barRef.current && document.activeElement !== cellRef.current) commit(); }, 120)} className="w-full bg-white px-1 -mx-1 text-left font-mono focus:outline-none" aria-label={`B${i + 1}`} />
                      ) : editing === 'bar' && isSel('B') && draft.trim().startsWith('=') ? (
                        <span className="block truncate text-left font-mono text-[11px] text-indigo-700" title={draft}>✎ {draft}</span>
                      ) : bCell(r, i)}
                    </td>
                  )}
                </tr>
              );
            })}
            <tr>
              <td className="border border-slate-300 bg-slate-50" />
              <td colSpan={2} className="border border-slate-300 px-2 py-1">
                <div className="flex flex-wrap items-center gap-1.5" data-sheet-add-kinds>
                  <button type="button" onClick={() => insertRow(rows.length)} className="text-[11px] font-bold text-indigo-600 cursor-pointer flex items-center gap-1 mr-1" data-sheet-add><Plus size={12} /> Add row</button>
                  <span className="text-[10px] text-slate-400">or add a:</span>
                  {[
                    ['number', 'Input', 'bg-blue-50 border-blue-200 text-blue-800', 'A box people fill in'],
                    ['formula', 'Formula', 'bg-emerald-50 border-emerald-200 text-emerald-800', 'A result worked out from other rows'],
                    ['select', 'Dropdown', 'bg-slate-50 border-slate-200 text-slate-700', 'People pick one of your choices'],
                    ['heading', 'Heading', 'bg-slate-50 border-slate-200 text-slate-700', 'A title row'],
                    ['currency', 'Currency', 'bg-amber-50 border-amber-200 text-amber-800', 'Pick a currency. Add a Local and a Quote one; in a formula, click the currency cell (or type fx) for the live rate'],
                    ['rate', 'Exchange rate', 'bg-amber-50 border-amber-200 text-amber-800', 'Shows "1 USD = 92.97 INR" (live) exactly here. Without this row it shows under the Quote currency'],
                  ].map(([kind, text, cls, tip]) => (
                    <button key={kind} type="button" title={tip} onClick={() => insertRow(rows.length, kind)} className={`px-2 py-0.5 rounded-md border text-[11px] font-bold cursor-pointer flex items-center gap-0.5 ${cls}`} data-sheet-add-kind={kind}><Plus size={11} /> {text}</button>
                  ))}
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* Settings of the selected row */}
      {row && (
        <div className="border-t border-slate-200 bg-slate-50 px-3 py-2 grid grid-cols-1 sm:grid-cols-2 gap-2 text-[10px] font-bold text-slate-500" data-sheet-settings>
          <div className="sm:col-span-2 text-[11px] text-slate-700">Row {sel.r + 1} settings · <span className="font-normal">{KIND_LABELS[row.kind]}</span></div>
          {row.kind === 'number' && (
            <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-md border border-blue-200 bg-blue-50/60 p-2" data-sheet-measure>
              <label>Unit dropdown for people (MT / Kg / Quintal / Lbs)
                <select value={row.measure || ''} onChange={(e) => update(sel.r, e.target.value ? { measure: e.target.value, base_unit: row.base_unit || (e.target.value === 'per_weight' ? 'KG' : 'MT') } : { measure: undefined, base_unit: undefined })} className={`${small} w-full font-normal`}>
                  <option value="">None</option>
                  <option value="weight">Weight (a quantity, e.g. 25 MT)</option>
                  <option value="per_weight">Price per weight (e.g. 10 per kg)</option>
                </select>
              </label>
              {row.measure && (
                <label>Your formulas use this row in
                  <select value={row.base_unit || 'MT'} onChange={(e) => update(sel.r, { base_unit: e.target.value })} className={`${small} w-full font-normal`}>
                    {WEIGHT_UNITS.map((u) => <option key={u.code} value={u.code}>{row.measure === 'per_weight' ? `per ${u.label}` : u.label}</option>)}
                  </select>
                </label>
              )}
              {row.measure && <div className="sm:col-span-2 font-normal text-slate-600">People can type the value in any unit; it is changed to {row.measure === 'per_weight' ? 'per ' : ''}{(WEIGHT_UNITS.find((u) => u.code === (row.base_unit || 'MT')) || {}).label} before your formulas run, so the formulas stay the same.</div>}
            </div>
          )}
          {row.kind !== 'heading' && row.kind !== 'currency' && row.kind !== 'rate' && (
            <label>Unit (optional)<input value={row.unit || ''} onChange={(e) => update(sel.r, { unit: e.target.value })} placeholder={hasCurrency ? 'e.g. {quote}/MT or {local}/kg' : 'e.g. INR/kg'} className={`${small} w-full font-normal`} /></label>
          )}
          <label>Small note under the name (optional)<input value={row.hint || ''} onChange={(e) => update(sel.r, { hint: e.target.value })} placeholder="e.g. per container" className={`${small} w-full font-normal`} /></label>
          {row.kind === 'select' && (
            <div className="sm:col-span-2 space-y-1">Choices (name = number used in formulas)
              {(row.options || []).map((o, k) => (
                <div key={k} className="flex items-center gap-1 font-normal">
                  <input value={o.label} onChange={(e) => update(sel.r, { options: row.options.map((x, j) => (j === k ? { ...x, label: e.target.value } : x)) })} className={`${small} flex-1`} placeholder="Name" />
                  <span>=</span>
                  <input type="number" step="any" value={o.value} onChange={(e) => update(sel.r, { options: row.options.map((x, j) => (j === k ? { ...x, value: Number(e.target.value) } : x)) })} className={`${small} w-24`} />
                  <button type="button" onClick={() => update(sel.r, { options: row.options.filter((_, j) => j !== k) })} className="p-1 text-rose-500 cursor-pointer" aria-label="Remove choice"><X size={12} /></button>
                </div>
              ))}
              <button type="button" onClick={() => update(sel.r, { options: [...(row.options || []), { label: `Option ${(row.options || []).length + 1}`, value: (row.options || []).length + 1 }] })} className="text-indigo-600 cursor-pointer">+ Add choice</button>
            </div>
          )}
          {row.kind === 'currency' && (
            <>
              <label>This box is the
                <select value={row.role || 'local'} onChange={(e) => update(sel.r, { role: e.target.value, default: e.target.value === 'quote' ? 'USD' : 'INR' })} className={`${small} w-full font-normal`}>
                  <option value="local">Local currency (values typed are in it)</option>
                  <option value="quote">Quote currency (results are shown in it)</option>
                </select>
              </label>
              <label>Starting currency
                {CurrencyPick ? <CurrencyPick value={row.default || (row.role === 'quote' ? 'USD' : 'INR')} onChange={(v) => update(sel.r, { default: v })} label="Starting currency" className={`${small} w-full font-normal`} /> : null}
              </label>
            </>
          )}
        </div>
      )}

      {/* Help */}
      <div className="border-t border-slate-200 px-3 py-2 text-[10.5px] text-slate-600 space-y-0.5 bg-white" data-sheet-help>
        <div className="font-bold text-slate-800 flex items-center gap-1"><Info size={11} /> Like Google Sheets</div>
        <div>Type a <b>name in column A</b> and a <b>number in column B</b> for a box people fill in (blue). Start column B with <b>=</b> for a formula (green), e.g. <code className="bg-slate-100 px-1 rounded">=B3*1000+B5</code>.</div>
        <div>While typing a formula, <b>click another cell</b> to add it. <b>Drag a row number</b> to move a row; formulas follow. Enter = next row, Esc = cancel, Delete = clear.</div>
        <div>Functions: {FUNCTION_NAMES.join(', ')}. <b>5%</b> = 0.05.{hasCurrency ? <> <b>fx</b> = today&apos;s exchange rate (local for 1 quote).</> : null}</div>
      </div>
    </div>
  );
}
