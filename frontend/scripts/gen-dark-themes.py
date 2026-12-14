"""Builds src/styles/dark-themes.css. Run after adding pages:  python scripts/gen-dark-themes.py
(it only writes rules for classes the source really uses)."""
import os, re
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
USED=set()
for root,_,files in os.walk(os.path.join(HERE, 'src')):
    for f in files:
        if f.endswith(('.jsx','.js','.tsx')):
            USED.update(re.findall(r'[A-Za-z0-9_:/\-\[\]#.]+', open(os.path.join(root,f),encoding='utf-8',errors='ignore').read()))
USED.update(open(os.path.join(HERE, 'index.html'),encoding='utf-8').read().split())
# Generates frontend/src/styles/dark-themes.css: one dark palette for every slate/white/tint class.
OP = [5,10,15,20,25,30,40,50,60,70,75,80,85,90,95]
def cls(names, variants=True, op=True):
    out = []
    for n in names:
        out.append(f'[class~="{n}"]')
        if op:
            out += [f'[class~="{n}/{o}"]' for o in OP]
    return out
def keep(sel):
    m = re.match(r'\[class~="([^"]+)"\]', sel)
    return (not m) or m.group(1) in USED
def rule(sels, body, suffix=''):
    sels = [x for x in sels if keep(x)]
    if not sels: return ''
    sels = ',\n'.join(f'.dark {s}{suffix}' for s in sels)
    return f'{sels} {{\n  {body}\n}}\n'

css = ['''/* Dark themes. "dark" = Graphite (neutral, default dark), "midnight" = deep blue.
   Both set the .dark class, so every existing dark: style keeps working; this file only makes the
   colours one calm, consistent palette (pages still use white/slate classes written for light mode). */
.dark {
  color-scheme: dark;
  --d-bg: #09090b;
  --d-sunken: #0e0e11;
  --d-surface: #131316;
  --d-raised: #1b1b20;
  --d-raised-2: #25252c;
  --d-hover: #1f1f25;
  --d-input: #0f0f12;
  --d-border: #24242b;
  --d-border-strong: #32323b;
  --d-text: #ededf0;
  --d-text-2: #c8c8cf;
  --d-text-3: #9d9da7;
  --d-muted: #72727c;
  --d-edge: rgba(255, 255, 255, 0.035);
}
.dark[data-theme="midnight"] {
  --d-bg: #050913;
  --d-sunken: #08101e;
  --d-surface: #0c1427;
  --d-raised: #131d35;
  --d-raised-2: #1b2846;
  --d-hover: #16213b;
  --d-input: #091121;
  --d-border: #1a2541;
  --d-border-strong: #27365c;
  --d-text: #e8edf7;
  --d-text-2: #c3cce1;
  --d-text-3: #95a2bf;
  --d-muted: #66738f;
  --d-edge: rgba(148, 178, 255, 0.05);
}
.dark body { background-color: var(--d-bg) !important; color: var(--d-text); }
''']
bg = lambda v: f'background-color: var({v}) !important;'
css.append(rule(cls(['bg-slate-950','dark:bg-slate-950','bg-[#fafafa]','dark:bg-[#0B0F19]','bg-brand-dark']), bg('--d-bg')))
css.append(rule(cls(['bg-slate-50','bg-gray-50','dark:bg-slate-900/40','dark:bg-slate-950/70'], op=True), bg('--d-sunken')))
css.append(rule(cls(['bg-white','dark:bg-slate-900','bg-gray-white']), bg('--d-surface')))
css.append(rule(cls(['bg-slate-100','bg-gray-100','dark:bg-slate-800','bg-slate-850','dark:bg-slate-850']), bg('--d-raised')))
css.append(rule(cls(['bg-slate-200','bg-gray-200','dark:bg-slate-700','bg-slate-750','dark:bg-slate-750']), bg('--d-raised-2')))
hov = []
for n in ['hover:bg-slate-50','hover:bg-white','dark:hover:bg-slate-800','dark:hover:bg-slate-900','hover:bg-gray-50']:
    hov += [f'[class~="{n}"]:hover'] + [f'[class~="{n}/{o}"]:hover' for o in OP]
css.append(rule(hov, bg('--d-hover')))
hov2 = []
for n in ['hover:bg-slate-100','hover:bg-slate-200','dark:hover:bg-slate-700','hover:bg-gray-100']:
    hov2 += [f'[class~="{n}"]:hover'] + [f'[class~="{n}/{o}"]:hover' for o in OP]
css.append(rule(hov2, bg('--d-raised-2')))
bd = lambda v: f'border-color: var({v}) !important;'
css.append(rule(cls(['border-slate-100','border-slate-200','border-gray-100','border-gray-200','dark:border-slate-800','dark:border-slate-700','border-white']), bd('--d-border')))
css.append(rule(cls(['border-slate-300','border-gray-300','dark:border-slate-600']), bd('--d-border-strong')))
css.append(rule(cls(['divide-slate-100','divide-slate-200','dark:divide-slate-800','dark:divide-slate-700'], op=True), 'border-color: var(--d-border) !important;', suffix=' > :not([hidden]) ~ :not([hidden])'))
tx = lambda v: f'color: var({v}) !important;'
css.append(rule(cls(['text-slate-900','text-slate-800','text-gray-900','text-gray-800','dark:text-white','dark:text-slate-100','dark:text-slate-50','text-fg'], op=False), tx('--d-text')))
css.append(rule(cls(['text-slate-700','text-slate-600','text-gray-700','text-gray-600','dark:text-slate-200','dark:text-slate-300'], op=False), tx('--d-text-2')))
css.append(rule(cls(['text-slate-500','text-gray-500','dark:text-slate-400'], op=False), tx('--d-text-3')))
css.append(rule(cls(['text-slate-400','text-gray-400','dark:text-slate-500'], op=False), tx('--d-muted')))

# Light colour tints (chips, badges, soft panels) become a glow of the same colour on dark
C = {'emerald':(16,185,129),'green':(34,197,94),'teal':(20,184,166),'cyan':(6,182,212),'sky':(14,165,233),'blue':(59,130,246),
     'indigo':(99,102,241),'violet':(139,92,246),'purple':(168,85,247),'fuchsia':(217,70,239),'pink':(236,72,153),'rose':(244,63,94),
     'red':(239,68,68),'orange':(249,115,22),'amber':(245,158,11),'yellow':(234,179,8),'lime':(132,204,22),
     'coral':(248,143,97),'gold':(253,198,74),'crimson':(235,78,85),'mint':(88,186,132)}
LIGHT_TXT = {'emerald':'#6ee7b7','green':'#86efac','teal':'#5eead4','cyan':'#67e8f9','sky':'#7dd3fc','blue':'#93c5fd','indigo':'#a5b4fc',
     'violet':'#c4b5fd','purple':'#d8b4fe','fuchsia':'#f0abfc','pink':'#f9a8d4','rose':'#fda4af','red':'#fca5a5','orange':'#fdba74',
     'amber':'#fcd34d','yellow':'#fde047','lime':'#bef264','coral':'#FFB599','gold':'#FCE78D','crimson':'#F8A9AC','mint':'#9DD5B3'}
for c,(r,g,b) in C.items():
    css.append(rule(cls([f'bg-{c}-50']), f'background-color: rgba({r},{g},{b},0.10) !important;'))
    css.append(rule(cls([f'bg-{c}-100']), f'background-color: rgba({r},{g},{b},0.15) !important;'))
    css.append(rule(cls([f'bg-{c}-200']), f'background-color: rgba({r},{g},{b},0.22) !important;'))
    hv = []
    for n in [f'hover:bg-{c}-50', f'hover:bg-{c}-100', f'hover:bg-{c}-200']:
        hv += [f'[class~="{n}"]:hover'] + [f'[class~="{n}/{o}"]:hover' for o in OP]
    css.append(rule(hv, f'background-color: rgba({r},{g},{b},0.20) !important;'))
    css.append(rule(cls([f'border-{c}-100',f'border-{c}-200',f'border-{c}-300']), f'border-color: rgba({r},{g},{b},0.28) !important;'))
    css.append(rule(cls([f'text-{c}-700',f'text-{c}-800',f'text-{c}-900'], op=False), f'color: {LIGHT_TXT[c]} !important;'))
    css.append(rule(cls([f'from-{c}-50',f'from-{c}-100'], op=False), f'--tw-gradient-from: rgba({r},{g},{b},0.10) var(--tw-gradient-from-position) !important; --tw-gradient-to: rgba({r},{g},{b},0) var(--tw-gradient-to-position) !important; --tw-gradient-stops: var(--tw-gradient-from), var(--tw-gradient-to) !important;'))
    css.append(rule(cls([f'to-{c}-50',f'to-{c}-100',f'via-{c}-50'], op=False), f'--tw-gradient-to: rgba({r},{g},{b},0.06) var(--tw-gradient-to-position) !important;'))
css.append(rule(cls(['to-white','to-slate-50','via-white'], op=False), '--tw-gradient-to: var(--d-surface) var(--tw-gradient-to-position) !important;'))
css.append(rule(cls(['from-white','from-slate-50'], op=False), '--tw-gradient-from: var(--d-surface) var(--tw-gradient-from-position) !important; --tw-gradient-to: transparent var(--tw-gradient-to-position) !important; --tw-gradient-stops: var(--tw-gradient-from), var(--tw-gradient-to) !important;'))

css.append('''
/* Depth without glare: a hairline top edge and a soft drop shadow instead of light-mode shadows */
.dark [class*="shadow"]:not(.shadow-none):not([class~="shadow-none"]) {
  --tw-shadow: inset 0 1px 0 0 var(--d-edge), 0 10px 30px -14px rgba(0, 0, 0, 0.75) !important;
  --tw-shadow-colored: inset 0 1px 0 0 var(--d-edge), 0 10px 30px -14px rgba(0, 0, 0, 0.75) !important;
}

/* Form fields */
.dark input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="color"]):not([class~="bg-transparent"]),
.dark select:not([class~="bg-transparent"]),
.dark textarea:not([class~="bg-transparent"]) {
  background-color: var(--d-input) !important;
}
.dark input, .dark select, .dark textarea {
  color: var(--d-text) !important;
  border-color: var(--d-border-strong) !important;
}
.dark input:not([type="checkbox"]):not([type="radio"]):focus,
.dark select:focus,
.dark textarea:focus {
  border-color: rgba(16, 185, 129, 0.6) !important;
}
.dark input::placeholder,
.dark textarea::placeholder { color: var(--d-muted) !important; }
.dark select option { background-color: var(--d-raised); color: var(--d-text); }
.dark input[type="date"]::-webkit-calendar-picker-indicator,
.dark input[type="datetime-local"]::-webkit-calendar-picker-indicator,
.dark input[type="time"]::-webkit-calendar-picker-indicator { filter: invert(0.8); }

/* Table headers and rows */
.dark thead tr, .dark thead th { color: var(--d-text-3) !important; }
.dark tbody tr:hover { background-color: var(--d-hover); }

.dark ::selection { background: rgba(16, 185, 129, 0.3); }
.dark ::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.12); }
.dark ::-webkit-scrollbar-thumb:hover { background: rgba(255, 255, 255, 0.22); }
''')
open(os.path.join(HERE, 'src', 'styles', 'dark-themes.css'),'w',encoding='utf-8',newline='\n').write('\n'.join(css))
print('ok')
