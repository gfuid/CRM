/**
 * Tests: the calculator sheet view turns box names into cell references (B5) and back.
 *   node admin/scripts/sheet-refs-test.mjs
 */
import { toSheetFormula, fromSheetFormula, renameInFormulas, insertAt, cellName } from '../src/data/sheetRefs.js';

let pass = 0; let fail = 0;
const check = (id, name, ok, got) => { if (ok) pass += 1; else fail += 1; console.log(`${ok ? 'PASS' : 'FAIL'} ${id} ${name}${ok ? '' : ` -> ${JSON.stringify(got)}`}`); };

const rows = [
  { key: 'tons', label: 'Total ton', kind: 'number' },
  { key: 'local_currency', label: 'Local currency', kind: 'currency' },
  { key: 'price_kg', label: 'Price per kg', kind: 'number' },
  { key: 'profit', label: 'Profit %', kind: 'number' },
  { key: 'fob', label: 'FOB', kind: 'formula', formula: 'ROUND(price_kg * 1000 * (1 + profit%) / fx, 2)' },
];

const shown = toSheetFormula(rows[4].formula, rows);
check('SR-01', 'Box names become cell refs; functions and fx stay', shown === '=ROUND(B3 * 1000 * (1 + B4%) / fx, 2)', shown);
check('SR-02', 'And back again', fromSheetFormula(shown, rows) === rows[4].formula, fromSheetFormula(shown, rows));
check('SR-03', 'Lower-case b3 and old R3 work too', fromSheetFormula('=b3 + R1', rows) === 'price_kg + tons', fromSheetFormula('=b3 + R1', rows));
check('SR-04', 'A ref to a row that does not exist stays (the check reports it)', fromSheetFormula('=B9 * 2', rows) === 'B9 * 2', fromSheetFormula('=B9 * 2', rows));
const moved = [rows[2], rows[0], rows[1], rows[3], rows[4]];
check('SR-05', 'After moving rows the same formula shows the new cell numbers', toSheetFormula(rows[4].formula, moved) === '=ROUND(B1 * 1000 * (1 + B4%) / fx, 2)', toSheetFormula(rows[4].formula, moved));
const renamed = renameInFormulas(rows, 'price_kg', 'price_per_kg');
check('SR-06', 'Renaming a box updates the formulas that use it', renamed[4].formula === 'ROUND(price_per_kg * 1000 * (1 + profit%) / fx, 2)', renamed[4].formula);
check('SR-07', 'Names inside other names are not touched', fromSheetFormula('=B1 + tons_extra', rows) === 'tons + tons_extra', fromSheetFormula('=B1 + tons_extra', rows));
check('SR-08', 'Empty formula shows "="', toSheetFormula('', rows) === '=', toSheetFormula('', rows));
const ins = insertAt('=B1 *', 5, 'B3');
check('SR-09', 'Clicking a cell inserts its ref at the caret with a space when needed', ins.text === '=B1 * B3' && ins.caret === 8, ins);
check('SR-10', 'No extra space after an operator or "("', insertAt('=(', 2, 'B2').text === '=(B2' && insertAt('=B1*', 4, 'B2').text === '=B1*B2', [insertAt('=(', 2, 'B2').text, insertAt('=B1*', 4, 'B2').text]);
check('SR-11', 'Row 1 is B1', cellName(0) === 'B1', cellName(0));

console.log(`SHEET REFS: ${pass} PASSED | ${fail} FAILED | TOTAL: ${pass + fail}`);
process.exit(fail ? 1 : 0);
