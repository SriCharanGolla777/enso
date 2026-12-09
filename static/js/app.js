const $ = id => document.getElementById(id);

const PHASE_MAP = {
  E: { name: 'El Niño', cls: 'e', color: 'var(--red)', bar: 'red' },
  L: { name: 'La Niña', cls: 'l', color: 'var(--blue)', bar: 'blue' },
  N: { name: 'Neutral', cls: 'n', color: 'var(--teal)', bar: 'teal' },
};

const FEAT_HINTS = {
  n: 'Central-eastern Pacific SST anomaly (3-mo mean)',
  dn: '3-month SST momentum (positive = warming)',
  w: 'Equatorial ocean heat content anomaly (precursor)',
  t: 'Top-300m ocean temperature anomaly',
  o: 'Cloud convection (negative = more equatorial rain)',
};

const PRESETS = {
  latest: { x: D.latest, label: `Latest (${D.latest_date})` },
  elnino: { x: [2.15, 0.85, 2.6, 1.75, -28.0], label: 'Super El Niño Scenario' },
  lanina: { x: [-1.55, -0.65, -2.1, -1.4, 24.0], label: 'Strong La Niña Scenario' },
  neutral: { x: [0.05, 0.08, 0.15, 0.05, 1.0], label: 'Neutral Transition' },
};

const IMPACTS = {
  elnino: [
    { region: '🇮🇳 India & South Asia', tag: 'Drier Monsoon Risk', cls: 'warm', text: 'Weakened Walker circulation often suppresses summer monsoon rainfall over central and northern India, elevating heatwave & drought risk.' },
    { region: '🇦🇺 Australia & Indonesia', tag: 'Drought & Bushfires', cls: 'warm', text: 'Warm waters shift eastward away from the Maritime Continent, bringing drier conditions, higher temperatures, and elevated fire risk.' },
    { region: '🇵🇪 Peru & Eastern Pacific', tag: 'Coastal Floods & Fishery Drop', cls: 'warm', text: 'Deepened thermocline halts cold nutrient-rich upwelling off South America, disrupting anchovy fisheries and triggering heavy coastal rain.' },
    { region: '🇺🇸 North America', tag: 'Jet Stream Shift', cls: 'warm', text: 'Stronger Pacific jet brings wetter, cooler winters to the southern US & California while northern US and western Canada turn milder.' },
    { region: '🐠 Global Coral Reefs', tag: 'Mass Bleaching Risk', cls: 'warm', text: 'Elevated tropical ocean temperatures combine with global warming to trigger severe coral bleaching events across the Indo-Pacific.' },
  ],
  lanina: [
    { region: '🇮🇳 India & South Asia', tag: 'Stronger Monsoon', cls: 'cool', text: 'Enhanced westward trade winds and warm western Pacific waters generally favor above-normal Indian monsoon rainfall and flood risk.' },
    { region: '🇦🇺 Australia & Indonesia', tag: 'Heavy Rain & Floods', cls: 'cool', text: 'Intensified convection over the Maritime Continent brings cooler days, cloudier skies, and widespread flooding across eastern Australia.' },
    { region: '🇵🇪 Peru & Eastern Pacific', tag: 'Strong Upwelling', cls: 'cool', text: 'Cold, nutrient-rich deep water surges to the surface along South America, boosting marine productivity while coastal deserts stay arid.' },
    { region: '🇺🇸 North America', tag: 'Drought South / Cold North', cls: 'cool', text: 'Jet stream shifts northward, bringing drier, warmer winters across the southern US and wetter, colder conditions to the Pacific Northwest.' },
    { region: '🌀 Atlantic Basin', tag: 'Active Hurricane Season', cls: 'cool', text: 'Reduced vertical wind shear over the tropical Atlantic typically fuels more frequent and intense Atlantic hurricanes.' },
  ],
};

// Parse ONI series (1950–2026)
const oni = D.oni.map(v => v / 100);
const sy = +D.start.slice(0, 4);
const sm = +D.start.slice(5);
const MO = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const idxToLabel = i => {
  const m = sm - 1 + i;
  return MO[m % 12] + ' ' + (sy + Math.floor(m / 12));
};
const idxToYM = i => {
  const m = sm - 1 + i;
  const yr = sy + Math.floor(m / 12);
  const mo = String((m % 12) + 1).padStart(2, '0');
  return `${yr}-${mo}`;
};
const phaseFromOni = v => (v >= 0.5 ? 'El Niño' : v <= -0.5 ? 'La Niña' : 'Neutral');
const strengthFromOni = v => {
  const a = Math.abs(v);
  return a >= 2 ? 'Very strong' : a >= 1.5 ? 'Strong' : a >= 1 ? 'Moderate' : a >= 0.5 ? 'Weak' : '–';
};
const clsFromPhase = t => (t === 'El Niño' ? 'e' : t === 'La Niña' ? 'l' : 'n');

// Extract official NOAA events (5+ overlapping seasons >= |0.5|)
const events = [];
for (let i = 0; i < oni.length; ) {
  if (Math.abs(oni[i]) >= 0.5) {
    const s = Math.sign(oni[i]);
    let j = i;
    while (j + 1 < oni.length && Math.sign(oni[j + 1]) === s && Math.abs(oni[j + 1]) >= 0.5) j++;
    if (j - i + 1 >= 5) {
      const pk = oni.slice(i, j + 1).reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a));
      events.push({
        i,
        j,
        ymStart: idxToYM(i),
        start: idxToLabel(i),
        end: idxToLabel(j),
        t: s > 0 ? 'El Niño' : 'La Niña',
        pk,
        str: strengthFromOni(pk),
        n: j - i + 1,
      });
    }
    i = j + 1;
  } else {
    i++;
  }
}

// App State
const state = {
  x: [...D.latest],
  horizon: 1,
  predictions: null,
  hindcastRecord: null,
  simMode: 'n',
  oniRange: [0, oni.length - 1],
  multiInd: 'wwv',
  evTypeFilter: 'all',
  evStrFilter: 'all',
  evYearFilter: '',
  diagHorizon: 1,
};

const histByDate = new Map(D.history.map(r => [r.date, r]));

// ==================== SUBTLE ANIMATED OCEAN CANVAS ====================
(function initOceanBg() {
  const c = $('oceanBg');
  if (!c) return;
  const ctx = c.getContext('2d');
  let w, h;
  const resize = () => {
    w = c.width = window.innerWidth;
    h = c.height = window.innerHeight;
  };
  resize();
  window.addEventListener('resize', resize);

  const pts = Array.from({ length: 34 }, () => ({
    x: Math.random() * window.innerWidth,
    y: Math.random() * window.innerHeight,
    vx: 0.25 + Math.random() * 0.45,
    r: 1 + Math.random() * 1.8,
    a: 0.15 + Math.random() * 0.35,
  }));

  function frame() {
    ctx.clearRect(0, 0, w, h);
    for (const p of pts) {
      p.x += p.vx;
      p.y += Math.sin(p.x * 0.01) * 0.18;
      if (p.x > w + 10) p.x = -10;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(125, 211, 252, ${p.a})`;
      ctx.fill();
    }
    requestAnimationFrame(frame);
  }
  frame();
})();

// ==================== NAVIGATION ====================
function switchTab(tabId) {
  document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('on', b.dataset.t === tabId));
  document.querySelectorAll('main > section').forEach(s => s.classList.toggle('on', s.id === tabId));
  if (tabId === 's' && state.simMode === 'sync') updatePacificSimulator('sync');
}

document.querySelectorAll('#nav button').forEach(b => {
  b.addEventListener('click', () => switchTab(b.dataset.t));
});

// ==================== FORECAST LAB ====================
function buildSliders() {
  $('latestBtnDate').textContent = D.latest_date;
  $('snapDate').textContent = D.latest_date;
  $('snapNino').textContent = `${D.latest[0] >= 0 ? '+' : ''}${D.latest[0].toFixed(2)} °C`;
  $('snapNino').className = `snap-val mono ${D.latest[0] >= 0.5 ? 'e' : D.latest[0] <= -0.5 ? 'l' : 'n'}`;
  $('snapWwv').textContent = `${D.latest[2] >= 0 ? '+' : ''}${D.latest[2].toFixed(2)}×10¹⁴`;

  const wrap = $('slidersWrap');
  wrap.innerHTML = D.features
    .map(
      (f, idx) => `
    <div class="slider-item">
      <div class="slider-head">
        <label for="p${idx}">${f.label}</label>
        <span class="mono m">${f.unit}</span>
      </div>
      <div class="slider-sub">${FEAT_HINTS[f.key] || ''}</div>
      <div class="slider-inputs">
        <input id="r${idx}" type="range" min="${f.min}" max="${f.max}" step="${f.step}" value="${state.x[idx]}">
        <input id="p${idx}" type="number" step="${f.step}" value="${state.x[idx]}">
      </div>
    </div>`
    )
    .join('');

  D.features.forEach((_, idx) => {
    const r = $('r' + idx);
    const n = $('p' + idx);
    r.addEventListener('input', () => {
      const v = parseFloat(r.value);
      n.value = v;
      state.x[idx] = v;
      clearPresetHighlights();
      schedulePredict();
    });
    n.addEventListener('input', () => {
      const v = parseFloat(n.value);
      if (!Number.isNaN(v)) {
        r.value = Math.max(parseFloat(r.min), Math.min(parseFloat(r.max), v));
        state.x[idx] = v;
        clearPresetHighlights();
        schedulePredict();
      }
    });
  });
}

function populateHistoricalSelect() {
  const sel = $('histDateSelect');
  const valid = D.history.filter(r => r.x !== null).slice().reverse();
  sel.innerHTML =
    '<option value="">Jump to any historical month (1980–2026)…</option>' +
    valid
      .map(r => {
        const tag = r.oni !== null ? ` (ONI ${r.oni >= 0 ? '+' : ''}${r.oni.toFixed(2)})` : '';
        return `<option value="${r.date}">${r.label}${tag}</option>`;
      })
      .join('');

  sel.addEventListener('change', () => {
    if (sel.value) loadHistoricalMonth(sel.value);
  });
}

function clearPresetHighlights() {
  document.querySelectorAll('[data-preset]').forEach(b => b.classList.remove('active'));
}

function setInputs(xArr) {
  state.x = xArr.map(v => Number(v));
  state.x.forEach((v, idx) => {
    const r = $('r' + idx);
    const n = $('p' + idx);
    if (n) n.value = v;
    if (r) r.value = Math.max(parseFloat(r.min), Math.min(parseFloat(r.max), v));
  });
  if (state.simMode === 'sync') updatePacificSimulator('sync');
}

function loadHistoricalMonth(ym) {
  const rec = histByDate.get(ym);
  if (!rec || !rec.x) return;
  state.hindcastRecord = rec;
  $('histDateSelect').value = ym;
  $('clearHindcast').hidden = false;
  clearPresetHighlights();
  setInputs(rec.x);
  runPredictAll();
}

function exitHindcast() {
  state.hindcastRecord = null;
  $('histDateSelect').value = '';
  $('clearHindcast').hidden = true;
  $('hindcastBanner').hidden = true;
}

$('clearHindcast').addEventListener('click', () => {
  exitHindcast();
  renderForecastOutputs();
});

document.querySelectorAll('[data-preset]').forEach(btn => {
  btn.addEventListener('click', () => {
    exitHindcast();
    clearPresetHighlights();
    btn.classList.add('active');
    const p = PRESETS[btn.dataset.preset];
    if (p) {
      setInputs(p.x);
      runPredictAll();
    }
  });
});

document.querySelectorAll('[data-hist]').forEach(btn => {
  btn.addEventListener('click', () => loadHistoricalMonth(btn.dataset.hist));
});

$('bl').addEventListener('click', () => {
  exitHindcast();
  clearPresetHighlights();
  document.querySelector('[data-preset="latest"]').classList.add('active');
  setInputs(D.latest);
  runPredictAll();
});

$('bp').addEventListener('click', () => runPredictAll());

document.querySelectorAll('#hzPills .hp').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#hzPills .hp').forEach(b => b.classList.remove('on'));
    btn.classList.add('on');
    state.horizon = parseInt(btn.dataset.h, 10);
    renderForecastOutputs();
  });
});

let predTimer = null;
function schedulePredict() {
  $('liveBadge').textContent = '● Updating…';
  clearTimeout(predTimer);
  predTimer = setTimeout(runPredictAll, 80);
}

async function runPredictAll(isInitial = false) {
  try {
    const res = await fetch('/api/predict_all', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ x: state.x }),
    });
    if (!res.ok) throw new Error('API error');
    state.predictions = await res.json();
    $('liveBadge').textContent = '● Live ML';

    if (isInitial) {
      updateSnapshotPredictions(state.predictions);
    }
    renderForecastOutputs();
  } catch (err) {
    $('liveBadge').textContent = '⚠ Offline';
    $('fhSummary').textContent = 'Could not reach /api/predict_all. Check that the Flask server is running.';
  }
}

function updateSnapshotPredictions(preds) {
  const p1 = preds['1'];
  const p3 = preds['3'];
  if (p1) {
    const m1 = PHASE_MAP[p1.predicted];
    const pct1 = Math.round(Math.max(...p1.probs) * 100);
    $('snapOutlook1').innerHTML = `<span class="${m1.cls}">${m1.name}</span> <span class="m">(${pct1}%)</span>`;
  }
  if (p3) {
    const m3 = PHASE_MAP[p3.predicted];
    const pct3 = Math.round(Math.max(...p3.probs) * 100);
    $('snapOutlook3').innerHTML = `<span class="${m3.cls}">${m3.name}</span> <span class="m">(${pct3}%)</span>`;
  }
}

function renderForecastOutputs() {
  if (!state.predictions) return;
  const h = state.horizon;
  const pred = state.predictions[String(h)];
  const accInfo = D.models[String(h)];
  const [pE, pL, pN] = pred.probs;
  const top = PHASE_MAP[pred.predicted];
  const topPct = Math.round(Math.max(pE, pL, pN) * 100);

  $('fhHorizonTag').textContent = `${h}-Month Lead Forecast`;
  $('fhPhase').innerHTML = `<span class="${top.cls}">${top.name}</span> <span class="mono" style="font-size:20px;color:var(--mut)">(${topPct}%)</span>`;
  $('fhSummary').textContent = state.hindcastRecord
    ? `Hindcast issued from ${state.hindcastRecord.label} conditions (${h} month${h > 1 ? 's' : ''} ahead).`
    : `Predicted dominant ENSO state ${h} month${h > 1 ? 's' : ''} from the entered ocean-atmosphere state.`;
  $('fhAcc').textContent = `${(accInfo.acc * 100).toFixed(1)}%`;
  $('fhBase').textContent = `${(accInfo.base * 100).toFixed(1)}%`;
  $('skillWarn').hidden = h < 9;

  // Hindcast banner
  const hb = $('hindcastBanner');
  if (state.hindcastRecord) {
    const act = state.hindcastRecord.actuals[String(h)];
    if (act && act.label) {
      const actMeta = PHASE_MAP[act.label];
      const hit = act.label === pred.predicted;
      hb.hidden = false;
      hb.innerHTML = `🕒 <strong>Hindcast Reality Check (${state.hindcastRecord.label} + ${h}m):</strong>
        Actual outcome was <b class="${actMeta.cls}">${actMeta.name}</b> (ONI ${act.oni >= 0 ? '+' : ''}${act.oni.toFixed(2)} °C) —
        <span class="${hit ? 'pos' : 'neg'}">${hit ? '✓ Model Hit' : '✗ Model Missed'}</span>`;
    } else {
      hb.hidden = false;
      hb.innerHTML = `🕒 <strong>${state.hindcastRecord.label} + ${h}m:</strong> Future ONI outcome beyond current dataset range (2026).`;
    }
  } else {
    hb.hidden = true;
  }

  // Probability bars
  const rows = [
    { name: 'El Niño', val: pE, cls: 'e', bar: 'red' },
    { name: 'La Niña', val: pL, cls: 'l', bar: 'blue' },
    { name: 'Neutral', val: pN, cls: 'n', bar: 'teal' },
  ];
  $('probBars').innerHTML = rows
    .map(
      r => `
    <div>
      <div class="prob-row-head">
        <span class="${r.cls}">${r.name}</span>
        <span class="mono">${(r.val * 100).toFixed(1)}%</span>
      </div>
      <div class="bar ${r.bar}"><i style="width:${(r.val * 100).toFixed(1)}%"></i></div>
    </div>`
    )
    .join('');

  renderTrajectoryChart();
  renderAttribution(pred);
  renderPhaseSpace();
}

function renderTrajectoryChart() {
  const horizons = [1, 3, 6, 9, 12];
  const W = 460, H = 220, padL = 38, padR = 20, padT = 18, padB = 30;
  const cw = W - padL - padR, ch = H - padT - padB;
  const xPos = idx => padL + (idx / (horizons.length - 1)) * cw;
  const yPos = p => padT + (1 - p) * ch;

  let svg = '';
  [0, 0.25, 0.5, 0.75, 1].forEach(v => {
    const y = yPos(v);
    svg += `<line x1="${padL}" x2="${W - padR}" y1="${y}" y2="${y}" stroke="rgba(255,255,255,0.1)"/>`;
    svg += `<text x="${padL - 6}" y="${y + 4}" text-anchor="end" font-size="10" fill="var(--mut)">${Math.round(v * 100)}%</text>`;
  });

  // Active horizon highlight band
  const activeIdx = horizons.indexOf(state.horizon);
  if (activeIdx >= 0) {
    const ax = xPos(activeIdx);
    svg += `<line x1="${ax}" x2="${ax}" y1="${padT}" y2="${H - padB}" stroke="rgba(255,255,255,0.35)" stroke-dasharray="4 3"/>`;
  }

  const series = [
    { idx: 0, color: 'var(--red)', label: 'E' },
    { idx: 1, color: 'var(--blue)', label: 'L' },
    { idx: 2, color: 'var(--teal)', label: 'N' },
  ];

  series.forEach(s => {
    const pts = horizons.map((h, i) => `${xPos(i).toFixed(1)},${yPos(state.predictions[String(h)].probs[s.idx]).toFixed(1)}`).join(' ');
    svg += `<polyline fill="none" stroke="${s.color}" stroke-width="2.6" stroke-linejoin="round" points="${pts}"/>`;
    horizons.forEach((h, i) => {
      const val = state.predictions[String(h)].probs[s.idx];
      const cx = xPos(i), cy = yPos(val);
      const r = h === state.horizon ? 5 : 3.5;
      svg += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${s.color}" stroke="#061830" stroke-width="1.5"><title>${h}m: ${Math.round(val * 100)}%</title></circle>`;
    });
  });

  horizons.forEach((h, i) => {
    const ax = xPos(i);
    const active = h === state.horizon;
    svg += `<text x="${ax}" y="${H - 10}" text-anchor="middle" font-size="11" font-weight="${active ? '700' : '500'}" fill="${active ? '#fff' : 'var(--mut)'}">${h}m</text>`;
  });

  $('trajSvg').innerHTML = svg;
}

function renderAttribution(pred) {
  const targetCls = pred.predicted;
  const targetMeta = PHASE_MAP[targetCls];
  $('attrHorizonLbl').textContent = `${state.horizon}m`;
  $('attrTargetLbl').textContent = targetMeta.name;
  $('attrTargetLbl').className = targetMeta.cls;

  const vals = pred.contribs[targetCls];
  const maxAbs = Math.max(0.5, ...vals.map(v => Math.abs(v)));

  $('attribChart').innerHTML = D.features
    .map((f, i) => {
      const v = vals[i];
      const pct = Math.min(48, (Math.abs(v) / maxAbs) * 48);
      const left = v >= 0 ? 50 : 50 - pct;
      const color = v >= 0 ? 'var(--green)' : 'var(--red)';
      return `
        <div class="attr-row">
          <span class="attr-name" title="${f.label}">${f.label}</span>
          <div class="attr-track">
            <div class="attr-mid"></div>
            <div class="attr-fill" style="left:${left.toFixed(1)}%;width:${pct.toFixed(1)}%;background:${color}"></div>
          </div>
          <span class="attr-val ${v >= 0 ? 'pos' : 'neg'}">${v >= 0 ? '+' : ''}${v.toFixed(2)}</span>
        </div>`;
    })
    .join('');
}

function renderPhaseSpace() {
  const hStr = String(state.horizon);
  $('phaseHorizonLbl').textContent = `${state.horizon} month${state.horizon > 1 ? 's' : ''}`;
  const W = 700, H = 260, padL = 48, padR = 20, padT = 16, padB = 34;
  const cw = W - padL - padR, ch = H - padT - padB;
  const xMin = -2.6, xMax = 3.1; // Nino 3.4
  const yMin = -4.0, yMax = 4.2; // WWV
  const sx = v => padL + ((Math.max(xMin, Math.min(xMax, v)) - xMin) / (xMax - xMin)) * cw;
  const sy = v => padT + (1 - (Math.max(yMin, Math.min(yMax, v)) - yMin) / (yMax - yMin)) * ch;

  let svg = '';
  // Axes & gridlines
  [-2, -1, 0, 1, 2, 3].forEach(xv => {
    const px = sx(xv);
    svg += `<line x1="${px}" x2="${px}" y1="${padT}" y2="${H - padB}" stroke="${xv === 0 ? 'rgba(255,255,255,0.25)' : 'rgba(255,255,255,0.07)'}"/>`;
    svg += `<text x="${px}" y="${H - 16}" text-anchor="middle" font-size="10" fill="var(--mut)">${xv > 0 ? '+' + xv : xv}°C</text>`;
  });
  [-3, -1.5, 0, 1.5, 3].forEach(yv => {
    const py = sy(yv);
    svg += `<line x1="${padL}" x2="${W - padR}" y1="${py}" y2="${py}" stroke="${yv === 0 ? 'rgba(255,255,255,0.25)' : 'rgba(255,255,255,0.07)'}"/>`;
    svg += `<text x="${padL - 6}" y="${py + 3}" text-anchor="end" font-size="10" fill="var(--mut)">${yv}</text>`;
  });
  svg += `<text x="${padL + cw / 2}" y="${H - 2}" text-anchor="middle" font-size="11" fill="var(--mut)">Niño 3.4 Anomaly (°C)</text>`;
  svg += `<text x="14" y="${padT + ch / 2}" text-anchor="middle" font-size="11" fill="var(--mut)" transform="rotate(-90 14 ${padT + ch / 2})">WWV (×10¹⁴ m³)</text>`;

  // Historical points
  for (const r of D.history) {
    if (!r.x) continue;
    const act = r.actuals[hStr];
    if (!act || !act.label) continue;
    const cx = sx(r.x[0]);
    const cy = sy(r.x[2]);
    const fill = act.label === 'E' ? 'var(--red)' : act.label === 'L' ? 'var(--blue)' : '#94a3b8';
    svg += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="2.7" fill="${fill}" opacity="0.58"><title>${r.label}: Niño3.4=${r.x[0]}, WWV=${r.x[2]} → +${hStr}m: ${PHASE_MAP[act.label].name}</title></circle>`;
  }

  // Current input crosshair
  const curX = sx(state.x[0]);
  const curY = sy(state.x[2]);
  svg += `<line x1="${curX}" x2="${curX}" y1="${padT}" y2="${H - padB}" stroke="var(--gold)" stroke-width="1" stroke-dasharray="3 3" opacity="0.7"/>`;
  svg += `<line x1="${padL}" x2="${W - padR}" y1="${curY}" y2="${curY}" stroke="var(--gold)" stroke-width="1" stroke-dasharray="3 3" opacity="0.7"/>`;
  svg += `<circle cx="${curX}" cy="${curY}" r="7.5" fill="var(--gold)" stroke="#031528" stroke-width="2.5"/>`;

  $('phaseSpaceSvg').innerHTML = svg;
}

// ==================== PACIFIC SIMULATOR & IMPACTS ====================
function updatePacificSimulator(mode) {
  state.simMode = mode;
  document.querySelectorAll('[data-s]').forEach(b => b.classList.toggle('p', b.dataset.s === mode));

  let nino = 0;
  let title = 'Normal State';
  let desc = 'Trade winds blow steadily east to west, piling warm water in the western Pacific while cold water wells up off South America.';
  let badgeColor = 'rgba(56, 189, 248, 0.18)', badgeText = 'var(--acc)';

  if (mode === 'e') {
    nino = 2.0;
    title = 'El Niño State';
    desc = 'Trade winds weaken or reverse. The warm pool and convective rainfall shift eastward, flattening the thermocline and suppressing cold Peruvian upwelling.';
    badgeColor = 'var(--red-soft)';
    badgeText = 'var(--red)';
  } else if (mode === 'l') {
    nino = -1.7;
    title = 'La Niña State';
    desc = 'Stronger trade winds push warm surface water far westward. The thermocline tilts steeply, intensifying cold upwelling in the eastern Pacific.';
    badgeColor = 'var(--blue-soft)';
    badgeText = 'var(--blue)';
  } else if (mode === 'sync') {
    nino = state.x[0];
    if (nino >= 0.5) {
      title = `Synced: El Niño Regime (+${nino.toFixed(2)} °C)`;
      badgeColor = 'var(--red-soft)';
      badgeText = 'var(--red)';
      desc = `Driven by your Forecast Lab inputs (Niño 3.4 = +${nino.toFixed(2)} °C, OLR = ${state.x[4]} W/m²): warm pool & convection slide east.`;
    } else if (nino <= -0.5) {
      title = `Synced: La Niña Regime (${nino.toFixed(2)} °C)`;
      badgeColor = 'var(--blue-soft)';
      badgeText = 'var(--blue)';
      desc = `Driven by your Forecast Lab inputs (Niño 3.4 = ${nino.toFixed(2)} °C, OLR = ${state.x[4]} W/m²): strong westward push & eastern upwelling.`;
    } else {
      title = `Synced: Neutral Regime (${nino >= 0 ? '+' : ''}${nino.toFixed(2)} °C)`;
      desc = `Driven by your Forecast Lab inputs (Niño 3.4 = ${nino.toFixed(2)} °C): near-normal Walker circulation.`;
    }
  }

  // Clamp factor k in [-1 (La Nina), +1 (El Nino)]
  const k = Math.max(-1, Math.min(1, nino / 1.8));
  // Thermocline depth: West y (170..265), East y (155..245)
  const westY = Math.round(240 - k * 35);
  const midY = Math.round(210 + k * 5);
  const eastY = Math.round(175 + k * 55);

  $('warmLayer').setAttribute('d', `M40,135 L780,135 L780,${eastY} Q410,${midY} 40,${westY} Z`);
  $('thermocline').setAttribute('d', `M40,${westY} Q410,${midY} 780,${eastY}`);

  // Convection cloud X: 155 (Normal), 450 (El Nino), 105 (La Nina)
  const cloudX = Math.round(165 + k * 270);
  $('convCloud').setAttribute('transform', `translate(${cloudX}, 42)`);

  // Upwelling visibility
  $('upwelling').style.opacity = k > 0.35 ? '0.18' : k < -0.35 ? '1' : '0.75';

  // Wind label
  const wl = $('windLabel');
  if (k > 0.45) {
    wl.textContent = '⟵  (Weakened Trade Winds / Westerly Wind Bursts)  ⟶';
    wl.setAttribute('fill', '#fca5a5');
  } else if (k < -0.45) {
    wl.textContent = '⟵  ⟵  ⟵  Intensified Trade Winds (Strong E → W)  ⟵  ⟵  ⟵';
    wl.setAttribute('fill', '#93c5fd');
  } else {
    wl.textContent = '⟵  ⟵  Equatorial Trade Winds (East to West)  ⟵  ⟵';
    wl.setAttribute('fill', '#f8fafc');
  }

  $('pacStateTitle').textContent = title;
  $('pacStateTitle').style.background = badgeColor;
  $('pacStateTitle').style.color = badgeText;
  $('pacT').textContent = desc;
}

document.querySelectorAll('[data-s]').forEach(btn => {
  btn.addEventListener('click', () => updatePacificSimulator(btn.dataset.s));
});

function renderImpacts(kind) {
  document.querySelectorAll('[data-impact]').forEach(b => b.classList.toggle('active', b.dataset.impact === kind));
  $('impactGrid').innerHTML = IMPACTS[kind]
    .map(
      item => `
    <div class="impact-card">
      <span class="impact-tag ${item.cls}">${item.tag}</span>
      <h4>${item.region}</h4>
      <p class="m">${item.text}</p>
    </div>`
    )
    .join('');
}

document.querySelectorAll('[data-impact]').forEach(btn => {
  btn.addEventListener('click', () => renderImpacts(btn.dataset.impact));
});

// ==================== HISTORY & EVENTS ====================
function renderOniChart() {
  const [i0, i1] = state.oniRange;
  const slice = oni.slice(i0, i1 + 1);
  const W = 920, H = 260, padL = 36, padR = 16, padT = 14, padB = 28;
  const cw = W - padL - padR, ch = H - padT - padB;
  const x = idx => padL + ((idx - i0) / Math.max(1, i1 - i0)) * cw;
  const y = v => padT + ch / 2 - (v / 3.0) * (ch / 2);

  let s = '';
  // Official event shading clipped to range
  events.forEach(e => {
    const a = Math.max(i0, e.i), b = Math.min(i1, e.j);
    if (a <= b) {
      s += `<rect x="${x(a).toFixed(1)}" y="${padT}" width="${Math.max(2, x(b) - x(a)).toFixed(1)}" height="${ch}" fill="${e.t === 'El Niño' ? 'var(--red)' : 'var(--blue)'}" opacity="0.16"/>`;
    }
  });

  // Gridlines & thresholds
  [-2, -1, -0.5, 0, 0.5, 1, 2].forEach(v => {
    const py = y(v);
    const isThresh = Math.abs(v) === 0.5;
    s += `<line x1="${padL}" x2="${W - padR}" y1="${py}" y2="${py}" stroke="${isThresh ? 'rgba(255,255,255,0.28)' : v === 0 ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.08)'}" ${isThresh ? 'stroke-dasharray="4 4"' : ''}/>`;
    if (Number.isInteger(v)) {
      s += `<text x="${padL - 6}" y="${py + 4}" text-anchor="end" font-size="10" fill="var(--mut)">${v > 0 ? '+' + v : v}</text>`;
    }
  });

  // Year ticks
  const spanYears = (i1 - i0) / 12;
  const stepYr = spanYears > 45 ? 10 : spanYears > 18 ? 5 : spanYears > 6 ? 2 : 1;
  const startYr = sy + Math.floor((sm - 1 + i0) / 12);
  const endYr = sy + Math.floor((sm - 1 + i1) / 12);
  for (let yr = Math.ceil(startYr / stepYr) * stepYr; yr <= endYr; yr += stepYr) {
    const idx = (yr - sy) * 12 - (sm - 1);
    if (idx >= i0 && idx <= i1) {
      s += `<text x="${x(idx).toFixed(1)}" y="${H - 8}" text-anchor="middle" font-size="10" fill="var(--mut)">${yr}</text>`;
    }
  }

  // Line path
  const pts = slice.map((v, k) => `${x(i0 + k).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  s += `<polyline fill="none" stroke="var(--acc)" stroke-width="1.8" points="${pts}"/>`;
  s += `<line id="chCross" x1="0" x2="0" y1="${padT}" y2="${padT + ch}" stroke="#fff" stroke-width="1" stroke-dasharray="3 3" visibility="hidden"/>`;
  s += `<circle id="chDot" cx="0" cy="0" r="4.5" fill="var(--gold)" stroke="#031528" stroke-width="1.5" visibility="hidden"/>`;
  s += `<rect id="chHit" x="${padL}" y="${padT}" width="${cw}" height="${ch}" fill="transparent" style="cursor:crosshair"/>`;

  const svgEl = $('ch');
  svgEl.innerHTML = s;

  const hit = $('chHit');
  const cross = $('chCross');
  const dot = $('chDot');
  const tip = $('chTooltip');

  hit.addEventListener('mousemove', ev => {
    const rect = svgEl.getBoundingClientRect();
    const relX = ((ev.clientX - rect.left) / rect.width) * W;
    const frac = Math.max(0, Math.min(1, (relX - padL) / cw));
    const idx = Math.round(i0 + frac * (i1 - i0));
    const v = oni[idx];
    const px = x(idx), py = y(v);

    cross.setAttribute('x1', px);
    cross.setAttribute('x2', px);
    cross.setAttribute('visibility', 'visible');
    dot.setAttribute('cx', px);
    dot.setAttribute('cy', py);
    dot.setAttribute('visibility', 'visible');

    const pName = phaseFromOni(v);
    const ym = idxToYM(idx);
    const canReplay = histByDate.has(ym) && histByDate.get(ym).x !== null;

    tip.hidden = false;
    tip.innerHTML = `
      <div style="font-weight:700;margin-bottom:2px">${idxToLabel(idx)}</div>
      <div>ONI: <b class="${clsFromPhase(pName)}">${v >= 0 ? '+' : ''}${v.toFixed(2)} °C</b></div>
      <div class="m">${pName} (${strengthFromOni(v)})</div>
      ${canReplay ? '<div style="color:var(--acc);font-size:11px;margin-top:3px">Click to replay in ML Lab →</div>' : ''}
    `;
    const leftPct = Math.min(78, Math.max(4, (px / W) * 100));
    tip.style.left = `${leftPct}%`;
    tip.style.top = '12px';
  });

  hit.addEventListener('mouseleave', () => {
    cross.setAttribute('visibility', 'hidden');
    dot.setAttribute('visibility', 'hidden');
    tip.hidden = true;
  });

  hit.addEventListener('click', ev => {
    const rect = svgEl.getBoundingClientRect();
    const relX = ((ev.clientX - rect.left) / rect.width) * W;
    const frac = Math.max(0, Math.min(1, (relX - padL) / cw));
    const idx = Math.round(i0 + frac * (i1 - i0));
    const ym = idxToYM(idx);
    if (histByDate.has(ym) && histByDate.get(ym).x !== null) {
      loadHistoricalMonth(ym);
      switchTab('p');
    }
  });
}

function setYearZoom(y1, y2) {
  const i0 = Math.max(0, (y1 - sy) * 12 - (sm - 1));
  const i1 = Math.min(oni.length - 1, (y2 - sy) * 12 + 11 - (sm - 1));
  state.oniRange = [i0, i1];
  renderOniChart();
}

document.querySelectorAll('#zoomBtns .chip').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#zoomBtns .chip').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    const r = btn.dataset.range;
    if (r === 'all') {
      state.oniRange = [0, oni.length - 1];
      renderOniChart();
    } else {
      const [a, b] = r.split('-').map(Number);
      setYearZoom(a, b);
    }
  });
});

document.querySelectorAll('[data-zoom]').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#zoomBtns .chip').forEach(b => b.classList.remove('active'));
    const [a, b] = btn.dataset.zoom.split('-').map(Number);
    setYearZoom(a, b);
  });
});

// Multi-indicator chart (1980–2026)
const IND_META = {
  wwv: { label: 'Warm Water Volume (×10¹⁴ m³)', scale: 4.5 },
  t300: { label: 'T300 Subsurface Temp (°C)', scale: 2.2 },
  soi: { label: 'Southern Oscillation Index (SOI)', scale: 4.0 },
  olr: { label: 'Central Pacific OLR (W/m²)', scale: 45.0 },
};

function renderMultiChart() {
  const rows = D.history;
  const ind = state.multiInd;
  const meta = IND_META[ind];
  $('secIndLabel').textContent = meta.label;

  const W = 920, H = 230, padL = 40, padR = 40, padT = 14, padB = 28;
  const cw = W - padL - padR, ch = H - padT - padB;
  const x = i => padL + (i / (rows.length - 1)) * cw;
  const y1 = v => padT + ch / 2 - (v / 3.0) * (ch / 2);
  const y2 = v => padT + ch / 2 - (v / meta.scale) * (ch / 2);

  let s = `<line x1="${padL}" x2="${W - padR}" y1="${padT + ch / 2}" y2="${padT + ch / 2}" stroke="rgba(255,255,255,0.22)"/>`;
  [-2, 0, 2].forEach(v => {
    s += `<text x="${padL - 6}" y="${y1(v) + 4}" text-anchor="end" font-size="10" fill="var(--gold)">${v}°</text>`;
  });
  for (let yr = 1980; yr <= 2025; yr += 5) {
    const idx = rows.findIndex(r => r.date.startsWith(String(yr)));
    if (idx >= 0) s += `<text x="${x(idx).toFixed(1)}" y="${H - 8}" text-anchor="middle" font-size="10" fill="var(--mut)">${yr}</text>`;
  }

  const pts1 = rows
    .map((r, i) => (r.nino34 !== null ? `${x(i).toFixed(1)},${y1(r.nino34).toFixed(1)}` : null))
    .filter(Boolean)
    .join(' ');
  const pts2 = rows
    .map((r, i) => (r[ind] !== null ? `${x(i).toFixed(1)},${y2(r[ind]).toFixed(1)}` : null))
    .filter(Boolean)
    .join(' ');

  s += `<polyline fill="none" stroke="var(--teal)" stroke-width="1.5" opacity="0.85" points="${pts2}"/>`;
  s += `<polyline fill="none" stroke="var(--gold)" stroke-width="1.8" points="${pts1}"/>`;

  $('multiSvg').innerHTML = s;
}

document.querySelectorAll('#indBtns .chip').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#indBtns .chip').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.multiInd = btn.dataset.ind;
    renderMultiChart();
  });
});

function renderEventTable() {
  const nEl = events.filter(e => e.t === 'El Niño').length;
  const nLa = events.filter(e => e.t === 'La Niña').length;
  const maxEl = events.filter(e => e.t === 'El Niño').reduce((a, b) => (b.pk > a.pk ? b : a));
  const maxLa = events.filter(e => e.t === 'La Niña').reduce((a, b) => (b.pk < a.pk ? b : a));

  $('evSummary').innerHTML = `
    <span class="kpi-pill e">${nEl} El Niño Events</span>
    <span class="kpi-pill l">${nLa} La Niña Events</span>
    <span class="kpi-pill">Peak El Niño: +${maxEl.pk.toFixed(2)} °C (${maxEl.start})</span>
    <span class="kpi-pill">Peak La Niña: ${maxLa.pk.toFixed(2)} °C (${maxLa.start})</span>
  `;

  const filtered = events.filter(e => {
    if (state.evTypeFilter !== 'all' && e.t !== state.evTypeFilter) return false;
    if (state.evStrFilter !== 'all' && e.str !== state.evStrFilter) return false;
    if (state.evYearFilter && !e.start.includes(state.evYearFilter) && !e.end.includes(state.evYearFilter)) return false;
    return true;
  });

  $('tb').innerHTML = filtered
    .slice()
    .reverse()
    .map(e => {
      const canReplay = histByDate.has(e.ymStart) && histByDate.get(e.ymStart).x !== null;
      return `
      <tr>
        <td class="${clsFromPhase(e.t)}">${e.t}</td>
        <td>${e.start}</td>
        <td>${e.end}</td>
        <td class="mono">${e.n}</td>
        <td class="mono">${e.pk >= 0 ? '+' : ''}${e.pk.toFixed(2)} °C</td>
        <td>${e.str}</td>
        <td>${canReplay ? `<button class="chip subtle" onclick="replayFromTable('${e.ymStart}')">Replay ML</button>` : '<span class="m">Pre-1980</span>'}</td>
      </tr>`;
    })
    .join('');
}

window.replayFromTable = ym => {
  loadHistoricalMonth(ym);
  switchTab('p');
};

document.querySelectorAll('[data-f]').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-f]').forEach(b => b.classList.remove('p'));
    btn.classList.add('p');
    state.evTypeFilter = btn.dataset.f;
    renderEventTable();
  });
});
$('strFilter').addEventListener('change', e => {
  state.evStrFilter = e.target.value;
  renderEventTable();
});
$('yrSearch').addEventListener('input', e => {
  state.evYearFilter = e.target.value.trim();
  renderEventTable();
});

// ==================== NOAA DETECTION LAB ====================
function updateSingleDetection(val) {
  if (Number.isNaN(val)) {
    $('ra').textContent = 'Enter a valid ONI number.';
    return;
  }
  $('a1Val').textContent = `${val >= 0 ? '+' : ''}${val.toFixed(2)} °C`;
  const pct = Math.max(2, Math.min(98, ((val + 2.5) / 5.0) * 100));
  $('a1Needle').style.left = `${pct}%`;

  const p = phaseFromOni(val);
  const str = strengthFromOni(val);
  $('ra').innerHTML = `
    <div style="font-size:18px;font-weight:700" class="${clsFromPhase(p)}">${p} ${p === 'Neutral' ? '' : `(${str})`}</div>
    <p class="m">Single-season ONI = ${val >= 0 ? '+' : ''}${val.toFixed(2)} °C. Official NOAA event declaration requires 5 consecutive overlapping seasons at or beyond ±0.5 °C.</p>
  `;
}

$('a1Range').addEventListener('input', () => {
  const v = parseFloat($('a1Range').value);
  $('a1').value = v;
  updateSingleDetection(v);
});
$('a1').addEventListener('input', () => {
  const v = parseFloat($('a1').value);
  if (!Number.isNaN(v)) {
    $('a1Range').value = Math.max(-2.5, Math.min(2.8, v));
    updateSingleDetection(v);
  }
});

function buildFiveSeasonInputs() {
  const defaults = [0.6, 0.9, 1.3, 1.5, 1.4];
  $('bi').innerHTML = [1, 2, 3, 4, 5]
    .map(n => `<div><label for="s${n}">Season ${n}</label><input id="s${n}" type="number" step="0.01" value="${defaults[n - 1]}"></div>`)
    .join('');

  [1, 2, 3, 4, 5].forEach(n => {
    $('s' + n).addEventListener('input', validateFiveSeasons);
  });
  validateFiveSeasons();
}

function validateFiveSeasons() {
  const vals = [1, 2, 3, 4, 5].map(n => parseFloat($('s' + n).value));
  $('seasonPills').innerHTML = vals
    .map((v, i) => {
      if (Number.isNaN(v)) return `<span class="sp-badge n">S${i + 1}: —</span>`;
      const cls = v >= 0.5 ? 'e' : v <= -0.5 ? 'l' : 'n';
      return `<span class="sp-badge ${cls}">S${i + 1}: ${v >= 0 ? '+' : ''}${v.toFixed(2)}</span>`;
    })
    .join('');

  if (vals.some(Number.isNaN)) {
    $('rb').textContent = 'Please fill in all five season values.';
    return;
  }
  const ne = vals.filter(x => x >= 0.5).length;
  const nl = vals.filter(x => x <= -0.5).length;
  const pk = vals.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a));

  if (ne === 5) {
    $('rb').innerHTML = `<b class="e">Official El Niño Event Declared</b> — all 5 seasons ≥ +0.5 °C. Peak: +${pk.toFixed(2)} °C (${strengthFromOni(pk).toLowerCase()}).`;
  } else if (nl === 5) {
    $('rb').innerHTML = `<b class="l">Official La Niña Event Declared</b> — all 5 seasons ≤ −0.5 °C. Peak: ${pk.toFixed(2)} °C (${strengthFromOni(pk).toLowerCase()}).`;
  } else {
    $('rb').innerHTML = `<b>No Official ENSO Event Declared.</b><p class="m">${ne} season(s) ≥ +0.5 °C and ${nl} season(s) ≤ −0.5 °C. All 5 consecutive seasons are required.</p>`;
  }
}

$('bb').addEventListener('click', validateFiveSeasons);
document.querySelectorAll('[data-det]').forEach(btn => {
  btn.addEventListener('click', () => {
    const arr = btn.dataset.det.split(',').map(Number);
    arr.forEach((v, i) => ($('s' + (i + 1)).value = v));
    validateFiveSeasons();
  });
});

// ==================== MODEL & ARCHITECTURE ====================
function renderModelDiagnostics() {
  const horizons = Object.keys(D.models);
  $('at').innerHTML =
    '<tr><th>Lead</th><th>ML Acc.</th><th>Baseline</th><th>Gain</th></tr>' +
    horizons
      .map(h => {
        const m = D.models[h];
        const diff = (m.acc - m.base) * 100;
        return `<tr>
          <td class="mono">${h} mo</td>
          <td class="mono"><b>${(m.acc * 100).toFixed(1)}%</b></td>
          <td class="mono">${(m.base * 100).toFixed(1)}%</td>
          <td class="mono ${diff >= 0 ? 'pos' : 'neg'}">${diff >= 0 ? '+' : ''}${diff.toFixed(1)} pp</td>
        </tr>`;
      })
      .join('');

  // Accuracy grouped bar chart
  const W = 460, H = 230, padL = 38, padR = 16, padT = 18, padB = 34;
  const cw = W - padL - padR, ch = H - padT - padB;
  const grpW = cw / horizons.length;
  const y = v => padT + (1 - v) * ch;

  let s = '';
  [0, 0.25, 0.5, 0.75, 1].forEach(v => {
    const py = y(v);
    s += `<line x1="${padL}" x2="${W - padR}" y1="${py}" y2="${py}" stroke="rgba(255,255,255,0.1)"/>`;
    s += `<text x="${padL - 6}" y="${py + 4}" text-anchor="end" font-size="10" fill="var(--mut)">${Math.round(v * 100)}%</text>`;
  });

  horizons.forEach((h, i) => {
    const m = D.models[h];
    const gx = padL + i * grpW + grpW * 0.2;
    const bw = grpW * 0.26;
    const h1 = ch * m.acc;
    const h2 = ch * m.base;
    s += `<rect x="${gx}" y="${y(m.acc)}" width="${bw}" height="${h1}" rx="4" fill="var(--acc)"><title>${h}m ML: ${(m.acc * 100).toFixed(1)}%</title></rect>`;
    s += `<rect x="${gx + bw + 4}" y="${y(m.base)}" width="${bw}" height="${h2}" rx="4" fill="rgba(148,163,184,0.45)"><title>${h}m Baseline: ${(m.base * 100).toFixed(1)}%</title></rect>`;
    s += `<text x="${gx + bw + 2}" y="${H - 12}" text-anchor="middle" font-size="11" fill="var(--fg)">${h}m</text>`;
  });
  s += `<rect x="${padL}" y="2" width="10" height="10" rx="2" fill="var(--acc)"/><text x="${padL + 15}" y="11" font-size="10.5" fill="var(--mut)">Logistic Regression ML</text>`;
  s += `<rect x="${padL + 155}" y="2" width="10" height="10" rx="2" fill="rgba(148,163,184,0.45)"/><text x="${padL + 170}" y="11" font-size="10.5" fill="var(--mut)">Persistence Baseline</text>`;
  $('accSvg').innerHTML = s;

  renderCoefTable(state.diagHorizon);
}

function renderCoefTable(h) {
  state.diagHorizon = h;
  const diag = D.diagnostics[String(h)];
  $('diagMeta').innerHTML = `
    <span class="kpi-pill">Training Samples: ${diag.samples}</span>
    <span class="kpi-pill e">El Niño: ${diag.counts.E}</span>
    <span class="kpi-pill l">La Niña: ${diag.counts.L}</span>
    <span class="kpi-pill n">Neutral: ${diag.counts.N}</span>
  `;

  $('coefTable').innerHTML =
    '<tr><th>Feature</th><th>Train Mean</th><th>Train Std</th><th class="e">El Niño Coef</th><th class="l">La Niña Coef</th><th class="n">Neutral Coef</th></tr>' +
    D.features
      .map(
        (f, i) => `
      <tr>
        <td><b>${f.label}</b> <span class="m">(${f.unit})</span></td>
        <td class="mono">${diag.mean[i]}</td>
        <td class="mono">${diag.scale[i]}</td>
        <td class="mono ${diag.coef.E[i] >= 0 ? 'pos' : 'neg'}">${diag.coef.E[i] >= 0 ? '+' : ''}${diag.coef.E[i]}</td>
        <td class="mono ${diag.coef.L[i] >= 0 ? 'pos' : 'neg'}">${diag.coef.L[i] >= 0 ? '+' : ''}${diag.coef.L[i]}</td>
        <td class="mono">${diag.coef.N[i] >= 0 ? '+' : ''}${diag.coef.N[i]}</td>
      </tr>`
      )
      .join('');
}

document.querySelectorAll('#diagPills .hp').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#diagPills .hp').forEach(b => b.classList.remove('on'));
    btn.classList.add('on');
    renderCoefTable(parseInt(btn.dataset.dh, 10));
  });
});

// ==================== INITIALIZE APP ====================
buildSliders();
populateHistoricalSelect();
updatePacificSimulator('n');
renderImpacts('elnino');
renderOniChart();
renderMultiChart();
renderEventTable();
updateSingleDetection(1.2);
buildFiveSeasonInputs();
renderModelDiagnostics();
runPredictAll(true);
