/*
 * Home page experience: an explorable, illustrative tumor microenvironment.
 *
 * Everything drawn here is a schematic built in code. No patient data is used.
 * The scientific statements in the panels come from the lab's publications and
 * are kept together in COPY below so they are easy to review and edit.
 *
 * A first visit opens with a full-screen film (FILM) that tells the story by itself, then settles
 * into the page. There the same story runs as a captioned tour (CHAPTERS), which the visitor can
 * pause, or take over and explore.
 * Levels the tour and the visitor move between:
 *   home  the tissue (or the same cells in expression space)
 *   cell  one selected cell, with a panel about its type
 *   net   inside a regulatory T cell's nucleus: the regulatory network
 *   syn   the contact between a CD8+ T cell and a tumor cell
 *
 * Requires three.js r128 (window.THREE). Without WebGL the poster image in the
 * page stays visible and nothing else happens.
 */
(() => {
  'use strict';

  const root = document.getElementById('experience');
  if (!root) return;
  const stage = root.querySelector('.xp-stage');
  const ui = {
    layer: root.querySelector('.xp-layer'),
    card: root.querySelector('.xp-card'),
    tip: root.querySelector('.xp-tip'),
    fade: root.querySelector('.xp-fade'),
    crumb: root.querySelector('.xp-crumb'),
    tools: root.querySelector('.xp-tools'),
    help: root.querySelector('.xp-help'),
    segSpace: root.querySelector('[data-seg="space"]'),
    segLook: root.querySelector('[data-seg="look"]'),
    dock: root.querySelector('.xp-dock'),
    play: root.querySelector('.xp-play'),
    playLabel: root.querySelector('.xp-play-label'),
    chapters: root.querySelector('.xp-chapters'),
    explore: root.querySelector('.xp-explore'),
    watch: root.querySelector('.xp-watch'),
    film: root.querySelector('.xp-film'),
    filmText: root.querySelector('.xp-film-text'),
    filmLine: root.querySelector('.xp-film-line'),
    filmSub: root.querySelector('.xp-film-sub'),
    filmProgress: root.querySelector('.xp-film-progress i'),
    skip: root.querySelector('.xp-skip'),
  };
  const THREE = window.THREE;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const docEl = document.documentElement;
  function useStaticFallback() {
    root.classList.add('is-static');
    root.dataset.level = 'static';
    docEl.classList.remove('xp-film-pending', 'xp-film-open');
    root.classList.remove('is-film');
  }
  if (!THREE) { useStaticFallback(); return; }
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
  } catch (err) {
    useStaticFallback();
    return;
  }
  const canvas = renderer.domElement;
  canvas.className = 'xp-gl';
  canvas.setAttribute('aria-hidden', 'true');
  stage.insertBefore(canvas, stage.firstChild);

  /* ------------------------------------------------------------------ helpers */

  let seed = 20231;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const gauss = () => { let u = 0; for (let i = 0; i < 6; i++) u += rnd(); return u - 3; };
  const rdir = () => { const z = rnd() * 2 - 1, a = rnd() * Math.PI * 2, r = Math.sqrt(1 - z * z); return [r * Math.cos(a), r * Math.sin(a), z]; };
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const ease = (u) => { u = clamp(u, 0, 1); return u * u * u * (u * (u * 6 - 15) + 10); };
  const V3 = THREE.Vector3;
  const X_AXIS = new V3(1, 0, 0);

  /* --------------------------------------------------------------------- copy */

  const TUMOR = 0, CD8 = 1, TREG = 2, MAC = 3, CAF = 4, ENDO = 5, RBC = 6;
  const TYPES = [
    { name: 'Tumor cell', sub: 'malignant epithelium', col: [0.63, 0.60, 0.75], r: [8.4, 11], irr: 0.15, nuc: 0.58 },
    { name: 'CD8⁺ T cell', sub: 'cytotoxic lymphocyte', col: [0.15, 0.36, 0.70], r: [4.2, 4.9], irr: 0.05, nuc: 0.74 },
    { name: 'Regulatory T cell', sub: 'FOXP3⁺ CD4⁺', col: [0.86, 0.34, 0.10], r: [4.2, 4.9], irr: 0.05, nuc: 0.74 },
    { name: 'Macrophage', sub: 'tumor-associated, myeloid', col: [0.13, 0.58, 0.53], r: [7, 9], irr: 0.27, nuc: 0.42 },
    { name: 'Fibroblast', sub: 'cancer-associated', col: [0.80, 0.68, 0.48], r: [4.6, 5.6], irr: 0.07, nuc: 0.55 },
    { name: 'Endothelial cell', sub: 'capillary wall', col: [0.86, 0.55, 0.60], r: [4.4, 5.2], irr: 0.04, nuc: 0.5 },
    { name: 'Erythrocyte', sub: 'capillary lumen', col: [0.82, 0.22, 0.20], r: [3.3, 3.6], irr: 0, nuc: 0 },
  ];

  const ref = (text) => `<p class="xp-ref">${text}</p>`;
  const COPY = {
    home: {
      kicker: 'Tumor–stroma interface · schematic',
      title: 'Explore the tumor microenvironment',
      body: '<p>A tumor nest, cancer-associated fibroblasts along collagen, a capillary, and the immune infiltrate. CD8⁺ T cells and FOXP3⁺ regulatory T cells accumulate at the stromal margin; macrophages sit inside the nest and around the vessel.</p><p>Point at any cell to identify it. Select a marked cell to go deeper.</p>',
    },
    expression: {
      kicker: 'Expression space · schematic',
      title: 'The same cells after dissociation and sequencing',
      body: '<p>Each cell is now placed by molecular similarity, not by position. Transcript dropout limits what gene counts alone resolve, so we cluster on protein activity, inferred with VIPER from lineage-specific ARACNe regulatory networks. Erythrocytes drop out: no nucleus, no RNA.</p>',
    },
    cells: {
      [TUMOR]: {
        kicker: 'Malignant epithelium',
        title: 'Tumor cells',
        body: '<p>Tumor-cell-intrinsic programs shape which immune cells get in. The same network approach used for immune cells identifies master regulators of tumor cell states, and the drugs predicted to invert them.</p>',
      },
      [CD8]: {
        kicker: 'CD8⁺ cytotoxic T lymphocyte',
        title: 'Effector T cells held at the tumor margin',
        body: '<p>Paired single-cell RNA and TCR sequencing follows individual clonotypes through treatment, including clonal expansion and exhaustion states. Whether these cells kill depends on signals exchanged at the point of contact with their target.</p>' + ref('Select the marker to see the immune synapse.'),
      },
      [TREG]: {
        kicker: 'FOXP3⁺ CD4⁺ · tumor-infiltrating regulatory T cell',
        title: 'TI-Tregs and resistance to checkpoint blockade',
        body: '<p>Tumor-infiltrating Tregs suppress effector T cells and limit the efficacy of checkpoint inhibitors, but systemic Treg depletion causes autoimmunity. We compared tumor-infiltrating with peripheral Tregs from 36 patients across four malignancies to find what is specific to the tumor.</p>' + ref('Obradovic et al., Cancer Cell 2023. Select the marker to enter the nucleus.'),
      },
      [MAC]: {
        kicker: 'Myeloid · tumor-associated macrophage',
        title: 'TREM2⁺ APOE⁺ C1Q⁺ macrophages and recurrence',
        body: '<p>Single-cell protein activity analysis of treatment-naive clear cell renal carcinoma resolved a tumor-specific macrophage population marked by TREM2, APOE and C1Q. It was confirmed by multispectral immunofluorescence and was enriched in tumors that recurred after surgery.</p><p>The lines mark this cell’s neighbors: the candidate ligand–receptor interactions that the same analysis infers.</p>' + ref('Obradovic et al., Cell 2021.'),
      },
      [CAF]: {
        kicker: 'Stroma · cancer-associated fibroblast',
        title: 'Fibroblasts that exclude or support immunity',
        body: '<p>Fibroblast states can hold T cells out of the tumor nest or help them in. In head and neck cancer, immunostimulatory fibroblast subpopulations predicted response to immunotherapy.</p>' + ref('Obradovic et al., Clinical Cancer Research 2022.'),
      },
      [ENDO]: {
        kicker: 'Vasculature',
        title: 'Endothelial cells',
        body: '<p>The capillary wall is where circulating immune cells adhere and cross into the tissue, so its state helps decide which cells reach the tumor.</p>',
      },
      [RBC]: {
        kicker: 'Capillary lumen',
        title: 'Erythrocytes',
        body: '<p>Anucleate, so absent from sequencing data. The vessel matters here as the route by which immune cells enter the tissue.</p>',
      },
    },
    net: {
      kicker: 'Inside the nucleus · ARACNe network, schematic',
      title: 'Master regulators of the tumor-infiltrating state',
      body: '<p>Large nodes are transcriptional regulators; small nodes are their inferred targets. Seventeen candidate master regulators distinguished tumor-infiltrating from peripheral Tregs.</p><p>Select a highlighted regulator to see how its activity is measured.</p>' + ref('Obradovic et al., Cancer Cell 2023.'),
    },
    netDrug: {
      kicker: 'Drug prediction · schematic',
      title: 'Inverting the master regulator program',
      body: '<p>Compounds are ranked by how strongly their perturbation profiles invert master regulator activity. For tumor-infiltrating Tregs, low-dose gemcitabine ranked first. In mice it depleted these Tregs, slowed tumor growth only in immunocompetent hosts, and improved the response to anti-PD-1.</p>' + ref('Obradovic et al., Cancer Cell 2023.'),
    },
    mr: {
      kicker: 'VIPER · regulon enrichment, schematic',
      body: '<canvas class="xp-plot" role="img" aria-label="Enrichment plot. The regulator’s activated targets cluster at the tumor-infiltrating end of the ranked signature and its repressed targets at the other end."></canvas><p>Activity is inferred from where the regulator’s activated and repressed targets fall in the ranked signature of tumor-infiltrating versus peripheral Tregs.</p><p>A pooled in vivo CRISPR–Cas9 screen found eight regulators essential for Treg recruitment or retention in tumors; Trps1 knockout reduced tumor growth.</p>' + ref('Obradovic et al., Cancer Cell 2023.'),
    },
    syn: {
      kicker: 'Immune synapse · seen from inside the T cell, schematic',
      title: 'PD-1 restrains the T cell at the point of contact',
      body: '<p>The two membranes are about 15 nm apart. T cell receptors bound to peptide–MHC cluster at the centre of the contact. PD-1 on the T cell engages PD-L1 on the tumor cell in the same microclusters, recruits the phosphatase SHP2, and damps TCR and CD28 signalling.</p>' + ref('Select the marker to add a checkpoint inhibitor.'),
    },
    synBlocked: {
      kicker: 'Immune synapse · with anti-PD-1',
      title: 'Checkpoint blockade',
      body: '<p>The antibody occupies PD-1 and PD-L1 can no longer bind, so signalling through the TCR and CD28 is restored. Whether that is enough depends on the rest of the microenvironment: which patients respond, and which cells stand in the way, is what the lab’s trial analyses address.</p>' + ref('For example Hawley, Obradovic et al., Cancer Cell 2023.'),
    },
  };
  // Captions for the tour that plays by itself. Short enough to read in about ten seconds.
  COPY.tour = {
    tissue: {
      kicker: 'Tumor microenvironment · schematic',
      title: 'A tumor is an ecosystem',
      body: '<p>Malignant cells grow among fibroblasts, vessels and immune cells. Whether immunotherapy works is decided by how these cells interact.</p>',
    },
    margin: {
      kicker: 'Immune exclusion',
      title: 'T cells arrive, and are held at the margin',
      body: '<p>CD8⁺ T cells gather in the stroma around the tumor nest, alongside FOXP3⁺ regulatory T cells. Few reach the tumor cells.</p>',
    },
    synapse: {
      kicker: 'Immune synapse · seen from inside the T cell',
      title: 'Where a T cell meets its target',
      body: '<p>T cell receptors bound to peptide–MHC cluster at the centre of the contact. Beside them PD-1 engages PD-L1, recruits the phosphatase SHP2, and damps the signal.</p>',
    },
    blockade: {
      kicker: 'Checkpoint blockade',
      title: 'Anti-PD-1 releases the brake',
      body: '<p>The antibody occupies PD-1, PD-L1 can no longer bind, and signalling through the TCR and CD28 recovers. Yet many patients still do not respond.</p>',
    },
    macrophage: {
      kicker: 'Myeloid cells · tumor-associated macrophage',
      title: 'Other cells stand in the way',
      body: '<p>In clear cell renal carcinoma, a TREM2⁺ APOE⁺ C1Q⁺ macrophage population was enriched in tumors that recurred after surgery. The lines mark this cell’s neighbors.</p>' + ref('Obradovic et al., Cell 2021.'),
    },
    profile: {
      kicker: 'Single-cell profiling · expression space',
      title: 'Every cell, one at a time',
      body: '<p>After dissociation and sequencing, cells are placed by molecular similarity. We cluster on protein activity, inferred with VIPER from ARACNe regulatory networks, which resolves states that transcript counts blur.</p>',
    },
    treg: {
      kicker: 'FOXP3⁺ CD4⁺ regulatory T cell',
      title: 'What makes tumor Tregs different?',
      body: '<p>Tumor-infiltrating Tregs suppress effector T cells, but depleting Tregs systemically causes autoimmunity. We compared tumor with peripheral Tregs from 36 patients across four malignancies.</p>' + ref('Obradovic et al., Cancer Cell 2023.'),
    },
    network: {
      kicker: 'Inside the nucleus · regulatory network',
      title: 'Master regulators of the tumor-infiltrating state',
      body: '<p>Seventeen regulators distinguished tumor-infiltrating from peripheral Tregs. A pooled in vivo CRISPR screen found eight of them essential for Treg recruitment or retention in tumors.</p>',
    },
    regulator: {
      kicker: 'VIPER · regulon enrichment, schematic',
      title: 'TRPS1',
      body: '<canvas class="xp-plot" role="img" aria-label="Enrichment plot. The regulator’s activated targets cluster at the tumor-infiltrating end of the ranked signature and its repressed targets at the other end."></canvas><p>A regulator’s activity is read from where its targets fall in the ranked signature. Trps1 knockout reduced tumor growth.</p>',
    },
    drug: {
      kicker: 'Drug prediction',
      title: 'From master regulators to a combination',
      body: '<p>Drugs are ranked by how strongly they invert the program. Low-dose gemcitabine ranked first, depleted tumor Tregs in mice, and improved the response to anti-PD-1.</p>' + ref('Obradovic et al., Cancer Cell 2023.'),
    },
  };
  const CRUMB = { home: 'Tumor microenvironment', net: 'Regulatory network', syn: 'Immune synapse' };

  /* ------------------------------------------------------------ tissue layout */

  const NEST = { c: [-55, 0, 10], r: [118, 88, 72] };   // tumor nest: centre and radii of an ellipsoid
  const vesselCurve = new THREE.CatmullRomCurve3([
    new V3(142, -170, 34), new V3(152, -70, 8), new V3(130, 5, -18), new V3(150, 85, 6), new V3(140, 175, 30),
  ]);
  const VESSEL_R = 12.5;
  const cells = [];

  const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; };
  const onNest = (d, s) => [NEST.c[0] + d[0] * NEST.r[0] * s, NEST.c[1] + d[1] * NEST.r[1] * s, NEST.c[2] + d[2] * NEST.r[2] * s];
  const insideNest = (c) => ((c.x - NEST.c[0]) / NEST.r[0]) ** 2 + ((c.y - NEST.c[1]) / NEST.r[1]) ** 2 + ((c.z - NEST.c[2]) / NEST.r[2]) ** 2 < 1;

  function isFree(x, y, z, r, slack) {
    for (let j = 0; j < cells.length; j++) {
      const c = cells[j], dx = x - c.x, dy = y - c.y, dz = z - c.z, m = (r + c.r) * slack;
      if (dx * dx + dy * dy + dz * dz < m * m) return false;
    }
    return true;
  }
  function addCell(t, p, r) {
    const c = { t, x: p[0], y: p[1], z: p[2], r, sx: r, sy: r, sz: r, q: new THREE.Quaternion(), seed: rnd(), delay: rnd(), n: p[3] || null };
    cells.push(c);
    return c;
  }
  function place(t, count, sampler, slack) {
    const T = TYPES[t];
    for (let k = 0; k < count; k++) {
      for (let attempt = 0; attempt < 60; attempt++) {
        const p = sampler(), r = T.r[0] + rnd() * (T.r[1] - T.r[0]);
        if (isFree(p[0], p[1], p[2], r, slack)) { addCell(t, p, r); break; }
      }
    }
  }
  const sampleInside = () => onNest(rdir(), Math.cbrt(rnd()) * 0.97);
  const sampleMargin = () => { let d; do { d = rdir(); } while (d[0] < -0.25); return onNest(d, 1.05 + rnd() * 0.2); };
  const sampleStroma = () => { let d; do { d = rdir(); } while (d[0] < -0.1); const p = onNest(d, 1.32 + rnd() * 0.26); p[3] = d; return p; };
  const samplePerivascular = () => { const c = vesselCurve.getPoint(0.12 + rnd() * 0.76), d = rdir(), k = 18 + rnd() * 17; return [c.x + d[0] * k, c.y + d[1] * k, c.z + d[2] * k]; };
  const aggregates = [onNest(norm([0.72, 0.34, -0.6]), 1.12), onNest(norm([0.58, -0.5, -0.64]), 1.12)];
  const sampleAggregate = () => { const a = aggregates[rnd() < 0.55 ? 0 : 1]; return [a[0] + gauss() * 7, a[1] + gauss() * 7, a[2] + gauss() * 7]; };

  place(TUMOR, 310, sampleInside, 0.9);
  place(TREG, 40, sampleAggregate, 0.95);
  place(CD8, 64, sampleMargin, 0.95);
  place(CD8, 26, sampleInside, 0.95);
  place(MAC, 34, sampleInside, 0.95);
  place(MAC, 26, samplePerivascular, 0.95);
  place(CAF, 56, sampleStroma, 0.8);
  for (const c of cells) {
    if (c.t !== CAF) continue;                        // spindle cells lying along the nest boundary
    const n = new V3(c.n[0] / NEST.r[0], c.n[1] / NEST.r[1], c.n[2] / NEST.r[2]).normalize();
    const tangent = new V3().crossVectors(n, new V3(0.25, 0, 1)).normalize();
    c.q.setFromUnitVectors(X_AXIS, tangent);
    c.sx = c.r * 2.7; c.sy = c.r * 0.6; c.sz = c.r * 0.6;
  }
  {                                                   // endothelium: flat cells on the capillary's far wall
    const basis = new THREE.Matrix4();
    for (let k = 0; k < 44; k++) {
      const u = 0.04 + rnd() * 0.92, pt = vesselCurve.getPoint(u), t = vesselCurve.getTangent(u).normalize();
      const b1 = new V3().crossVectors(t, new V3(0, 0, 1)).normalize(), b2 = new V3().crossVectors(t, b1).normalize();
      let n;
      do { const a = rnd() * Math.PI * 2; n = b1.clone().multiplyScalar(Math.cos(a)).addScaledVector(b2, Math.sin(a)); } while (n.z < -0.2);
      const r = TYPES[ENDO].r[0] + rnd() * (TYPES[ENDO].r[1] - TYPES[ENDO].r[0]);
      const c = addCell(ENDO, [pt.x + n.x * VESSEL_R, pt.y + n.y * VESSEL_R, pt.z + n.z * VESSEL_R], r);
      c.q.setFromRotationMatrix(basis.makeBasis(t, n, new V3().crossVectors(t, n)));
      c.sx = r * 1.7; c.sy = r * 0.42; c.sz = r * 1.05; c.r = r * 0.9;
    }
  }
  for (let k = 0; k < 54; k++) {                      // erythrocytes, carried along the vessel each frame
    const a = rdir(), off = rnd() * 6.2;
    const c = addCell(RBC, [0, 0, 0], 3.4);
    c.sy = 1.5; c.u = rnd(); c.off = [a[0] * off, a[1] * off, a[2] * off]; c.spin = new V3(a[1], a[2], a[0]).normalize(); c.w = 0.6 + rnd();
  }
  const N = cells.length;

  // where each cell sits in expression space (a made-up embedding, one group per cell type)
  for (const c of cells) {
    let e;
    if (c.t === TUMOR) e = [125 + gauss() * 52, -15 + gauss() * 42, gauss() * 38];
    else if (c.t === CD8) { const a = 2.5 - rnd() * 1.9; e = [-70 - Math.cos(a) * 95 + gauss() * 11, 10 + Math.sin(a) * 70 + gauss() * 11, gauss() * 14]; }
    else if (c.t === TREG) e = [-168 + gauss() * 15, -42 + gauss() * 15, 18 + gauss() * 13];
    else if (c.t === MAC) e = [-52 + gauss() * 26, -100 + gauss() * 22, -8 + gauss() * 20];
    else if (c.t === CAF) e = [48 + gauss() * 22, 118 + gauss() * 18, 16 + gauss() * 16];
    else if (c.t === ENDO) e = [-150 + gauss() * 13, 128 + gauss() * 12, gauss() * 12];
    else e = [c.x, c.y, c.z];
    c.ex = e[0]; c.ey = e[1]; c.ez = e[2];
  }
  const CLUSTER_LABELS = [
    ['Tumor cells', 125, 52, 0], ['CD8⁺ T cells', -60, 104, 0], ['Tregs', -172, -12, 18],
    ['Macrophages', -52, -62, -8], ['Fibroblasts', 48, 152, 16], ['Endothelium', -150, 152, 0],
  ];

  function pickFeatured(type, score) {
    let best = -1, bestScore = Infinity;
    cells.forEach((c, i) => { if (c.t !== type) return; const s = score(c); if (s < bestScore) { bestScore = s; best = i; } });
    return best;
  }
  const FEATURED = {
    treg: pickFeatured(TREG, (c) => c.z + Math.abs(c.y - 20) * 0.4),
    mac: pickFeatured(MAC, (c) => (insideNest(c) ? 0 : 400) + c.z * 2 + Math.abs(c.y + 25) * 0.4 + Math.abs(c.x + 45) * 0.3),
    cd8: pickFeatured(CD8, (c) => (insideNest(c) ? 400 : 0) + c.z + Math.abs(c.y - 55) * 0.6 + Math.abs(c.x - 15) * 0.5),
  };

  /* ---------------------------------------------------------------- materials */

  const LOOKS = {
    light: { bg: new THREE.Color(0xf6f8fa), fibre: 0xb9c1cc, edge: 0x8a98aa, hubEdge: 0x1d4f91, link: 0x111418, wallA: new V3(0.97, 0.89, 0.89), wallB: new V3(0.90, 0.72, 0.74) },
    dark: { bg: new THREE.Color(0x05080d), fibre: 0x3a4656, edge: 0x4b5d75, hubEdge: 0x8fbcf5, link: 0xffffff, wallA: new V3(0.20, 0.04, 0.06), wallB: new V3(0.42, 0.10, 0.13) },
  };
  const U = {
    uTime: { value: 0 },
    uBg: { value: new V3(0.965, 0.973, 0.98) },
    uFog: { value: new THREE.Vector2(100, 700) },
    uMode: { value: 0 },                               // 0 illustration, 1 fluorescence
    uAccent: { value: new V3(0.76, 0.25, 0.05) },
  };

  // One shader draws every cell and molecule: a displaced sphere with a membrane rim and,
  // where aNuc > 0, a nucleus seen through the body.
  const cellMaterial = new THREE.ShaderMaterial({
    uniforms: U,
    vertexShader: `
      attribute vec3 aColor; attribute float aSeed; attribute float aIrr; attribute float aNuc; attribute float aGlow;
      uniform float uTime;
      varying vec3 vW; varying vec3 vN; varying vec3 vC; varying float vNucR; varying vec3 vCol; varying float vGlow;
      void main() {
        vec3 p = position;
        float n = sin(p.x * 2.3 + aSeed * 6.0) * sin(p.y * 2.9 + aSeed * 11.0) * sin(p.z * 2.6 + aSeed * 3.0);
        n += 0.5 * sin(p.x * 5.1 + aSeed * 2.0 + uTime * 0.5) * sin(p.y * 4.7 + aSeed + uTime * 0.37) * sin(p.z * 5.3 + aSeed * 5.0);
        p *= 1.0 + aIrr * n;
        vec4 w = modelMatrix * instanceMatrix * vec4(p, 1.0);
        vec3 sx = instanceMatrix[0].xyz, sy = instanceMatrix[1].xyz, sz = instanceMatrix[2].xyz;
        vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * (normal / vec3(dot(sx, sx), dot(sy, sy), dot(sz, sz))));
        vC = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        vW = w.xyz;
        vNucR = aNuc * min(length(sx), min(length(sy), length(sz)));
        vCol = aColor; vGlow = aGlow;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: `
      precision highp float;
      uniform vec3 uBg; uniform vec2 uFog; uniform float uMode; uniform vec3 uAccent;
      varying vec3 vW; varying vec3 vN; varying vec3 vC; varying float vNucR; varying vec3 vCol; varying float vGlow;
      void main() {
        vec3 ro = cameraPosition; vec3 rd = normalize(vW - ro); vec3 N = normalize(vN);
        float ndv = clamp(dot(N, -rd), 0.0, 1.0); float rim = pow(1.0 - ndv, 2.2);
        float nuc = 0.0, h = 1.0;
        if (vNucR > 0.0) {
          vec3 oc = vC - ro; float tca = dot(oc, rd); float d = sqrt(max(dot(oc, oc) - tca * tca, 0.0));
          nuc = 1.0 - smoothstep(vNucR * 0.86, vNucR, d); h = sqrt(max(1.0 - (d * d) / (vNucR * vNucR), 0.0));
        }
        float lit = 0.5 + 0.5 * dot(N, normalize(vec3(-0.45, 0.75, -0.5)));
        // illustration
        vec3 a = mix(vec3(1.0), vCol, 0.36); a = mix(a, vCol * 0.80, rim * 0.95); a *= 0.84 + 0.16 * lit;
        a = mix(a, mix(vCol * 0.50, vCol * 0.74, h), nuc * 0.88);
        vec3 s = vCol * (0.80 + 0.20 * lit); s = mix(s, vCol * 0.62, rim * 0.75); a = mix(a, s, vNucR > 0.0 ? 0.0 : 1.0);
        a = mix(a, uAccent, vGlow * (0.18 + 0.7 * rim));
        // fluorescence
        vec3 b = vCol * 0.10 + vCol * (pow(rim, 1.1) * 1.6) + vCol * 0.12 * lit;
        b = mix(b, vec3(0.16, 0.30, 0.82) * (0.28 + 0.5 * h), nuc * 0.9);                       // DAPI-like nuclei
        b = mix(b, vCol * (0.55 + 0.45 * lit) + vCol * rim * 0.9, vNucR > 0.0 ? 0.0 : 1.0);     // molecules and nodes are lit through
        b += vec3(1.0, 0.75, 0.5) * vGlow * (0.10 + 0.9 * rim);
        vec3 col = mix(a, b, uMode);
        float f = smoothstep(uFog.x, uFog.y, length(vW - ro));
        gl_FragColor = vec4(mix(col, uBg, f), 1.0);
      }`,
  });

  const SURFACE_VERTEX = `
    varying vec3 vW; varying vec3 vN;
    void main() { vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;

  // Capillary wall. Only the far side is drawn, so the lumen is open to view.
  const wallMaterial = new THREE.ShaderMaterial({
    uniforms: { uBg: U.uBg, uFog: U.uFog, uA: { value: new V3() }, uB: { value: new V3() }, uOp: { value: 1 } },
    side: THREE.BackSide, transparent: true, depthWrite: false,
    vertexShader: SURFACE_VERTEX,
    fragmentShader: `
      precision highp float;
      uniform vec3 uBg; uniform vec2 uFog; uniform vec3 uA; uniform vec3 uB; uniform float uOp;
      varying vec3 vW; varying vec3 vN;
      void main() {
        vec3 rd = normalize(vW - cameraPosition);
        float k = pow(1.0 - abs(dot(normalize(vN), rd)), 1.5);
        float f = smoothstep(uFog.x, uFog.y, length(vW - cameraPosition));
        gl_FragColor = vec4(mix(mix(uA, uB, k), uBg, f), uOp);
      }`,
  });

  // Plasma membranes in the synapse view, with a faint lipid head-group texture.
  function membraneMaterial(color, opacity) {
    const seeThrough = opacity < 1;
    return new THREE.ShaderMaterial({
      uniforms: { uBg: U.uBg, uFog: U.uFog, uMode: U.uMode, uAccent: U.uAccent, uCol: { value: new V3(color[0], color[1], color[2]) }, uGlow: { value: 0 }, uOp: { value: opacity } },
      transparent: seeThrough, depthWrite: !seeThrough, side: seeThrough ? THREE.DoubleSide : THREE.FrontSide,
      vertexShader: SURFACE_VERTEX,
      fragmentShader: `
        precision highp float;
        uniform vec3 uBg; uniform vec2 uFog; uniform float uMode; uniform vec3 uAccent; uniform vec3 uCol; uniform float uGlow; uniform float uOp;
        varying vec3 vW; varying vec3 vN;
        void main() {
          vec3 rd = normalize(vW - cameraPosition);
          float k = pow(1.0 - abs(dot(normalize(vN), rd)), 1.6);
          float st = 0.5 + 0.5 * sin(vW.y * 1.9) * sin(vW.z * 1.9 + vW.y * 0.6);
          vec3 a = mix(mix(vec3(1.0), uCol, 0.5), uCol * 0.78, k) * (0.94 + 0.06 * st);
          a = mix(a, uAccent, uGlow * 0.22 * (0.35 + k));
          vec3 b = uCol * 0.17 + uCol * k * 1.1 + uCol * 0.07 * st + vec3(1.0, 0.75, 0.5) * uGlow * 0.22 * (0.3 + k);
          float f = smoothstep(uFog.x, uFog.y, length(vW - cameraPosition));
          gl_FragColor = vec4(mix(mix(a, b, uMode), uBg, f), uOp + (1.0 - uOp) * uGlow * 0.25);
        }`,
    });
  }

  const sphereGeometry = new THREE.SphereGeometry(1, 22, 16);
  function makeInstanced(count) {
    const geometry = sphereGeometry.clone();
    const mesh = new THREE.InstancedMesh(geometry, cellMaterial, count);
    mesh.frustumCulled = false;
    const data = { col: new Float32Array(count * 3), seed: new Float32Array(count), irr: new Float32Array(count), nuc: new Float32Array(count), glow: new Float32Array(count) };
    geometry.setAttribute('aColor', new THREE.InstancedBufferAttribute(data.col, 3));
    geometry.setAttribute('aSeed', new THREE.InstancedBufferAttribute(data.seed, 1));
    geometry.setAttribute('aIrr', new THREE.InstancedBufferAttribute(data.irr, 1));
    geometry.setAttribute('aNuc', new THREE.InstancedBufferAttribute(data.nuc, 1));
    geometry.setAttribute('aGlow', new THREE.InstancedBufferAttribute(data.glow, 1));
    mesh.userData = data;
    return mesh;
  }
  const setColor = (mesh, i, c) => { const d = mesh.userData.col; d[i * 3] = c[0]; d[i * 3 + 1] = c[1]; d[i * 3 + 2] = c[2]; };
  function lineSegments(parent, positions, color, opacity) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    const material = new THREE.LineBasicMaterial({ color, transparent: true, opacity });
    parent.add(new THREE.LineSegments(geometry, material));
    return material;
  }

  /* --------------------------------------------------- glow for the fluorescence look */

  // In the dark look the picture is drawn to a texture, its bright parts are blurred, and the
  // blur is added back: stained membranes and nuclei glow the way they do under a microscope.
  const post = (() => {
    const quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), quadScene = new THREE.Scene();
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    quad.frustumCulled = false;
    quadScene.add(quad);
    const vertexShader = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
    const blur = new THREE.ShaderMaterial({
      uniforms: { tMap: { value: null }, uStep: { value: new THREE.Vector2() }, uCut: { value: 0 } },
      vertexShader, depthTest: false, depthWrite: false,
      fragmentShader: `
        precision highp float;
        uniform sampler2D tMap; uniform vec2 uStep; uniform float uCut; varying vec2 vUv;
        vec3 tap(vec2 uv) { vec3 c = texture2D(tMap, uv).rgb; float l = max(c.r, max(c.g, c.b)); return c * mix(1.0, smoothstep(0.5, 0.95, l), uCut); }
        void main() {
          vec3 c = tap(vUv) * 0.227;
          c += (tap(vUv + uStep * 1.385) + tap(vUv - uStep * 1.385)) * 0.316;
          c += (tap(vUv + uStep * 3.231) + tap(vUv - uStep * 3.231)) * 0.070;
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    const combine = new THREE.ShaderMaterial({
      uniforms: { tScene: { value: null }, tGlow: { value: null }, uGlow: { value: 0.8 }, uVignette: { value: 0 } },
      vertexShader, depthTest: false, depthWrite: false,
      fragmentShader: `
        precision highp float;
        uniform sampler2D tScene; uniform sampler2D tGlow; uniform float uGlow; uniform float uVignette; varying vec2 vUv;
        void main() {
          vec3 c = texture2D(tScene, vUv).rgb + texture2D(tGlow, vUv).rgb * uGlow;
          float v = smoothstep(0.95, 0.3, length((vUv - 0.5) * vec2(1.0, 0.9)));
          gl_FragColor = vec4(c * mix(1.0, 0.3 + 0.7 * v, uVignette), 1.0);
        }`,
    });
    let full = null, a = null, b = null;
    function size() {
      for (const target of [full, a, b]) if (target) target.dispose();
      const w = Math.max(2, Math.round(W * pixelRatio)), h = Math.max(2, Math.round(H * pixelRatio));
      full = renderer.capabilities.isWebGL2 ? new THREE.WebGLMultisampleRenderTarget(w, h) : new THREE.WebGLRenderTarget(w, h);
      a = new THREE.WebGLRenderTarget(Math.max(2, w >> 2), Math.max(2, h >> 2), { depthBuffer: false });
      b = a.clone();
    }
    function pass(source, target, x, y, cut) {
      blur.uniforms.tMap.value = source.texture; blur.uniforms.uStep.value.set(x, y); blur.uniforms.uCut.value = cut;
      renderer.setRenderTarget(target);
      renderer.render(quadScene, quadCamera);
    }
    function render(vignette) {
      renderer.setRenderTarget(full);
      renderer.render(scene, camera);
      quad.material = blur;
      pass(full, a, 1 / a.width, 0, 1); pass(a, b, 0, 1 / a.height, 0);            // bright parts, blurred
      pass(b, a, 2.2 / a.width, 0, 0); pass(a, b, 0, 2.2 / a.height, 0);           // and blurred wider
      quad.material = combine;
      combine.uniforms.tScene.value = full.texture; combine.uniforms.tGlow.value = b.texture; combine.uniforms.uVignette.value = vignette;
      renderer.setRenderTarget(null);
      renderer.render(quadScene, quadCamera);
    }
    return { size, render };
  })();

  /* -------------------------------------------------------------- scene: tissue */

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xf6f8fa, 100, 700);
  const BASE_FOV = 42;
  const camera = new THREE.PerspectiveCamera(BASE_FOV, 1.6, 0.5, 3000);

  const tissue = new THREE.Group();
  scene.add(tissue);
  const cellMesh = makeInstanced(N);
  tissue.add(cellMesh);
  cells.forEach((c, i) => {
    const T = TYPES[c.t], d = cellMesh.userData;
    setColor(cellMesh, i, [T.col[0] * (0.92 + rnd() * 0.16), T.col[1] * (0.92 + rnd() * 0.16), T.col[2] * (0.92 + rnd() * 0.16)]);
    d.seed[i] = c.seed; d.irr[i] = T.irr; d.nuc[i] = T.nuc;
  });
  const cur = new Float32Array(N * 3);                 // current position of every cell
  const curR = new Float32Array(N);                    // and its current pick radius (0 = not pickable)

  const vessel = new THREE.Mesh(new THREE.TubeGeometry(vesselCurve, 90, VESSEL_R, 18, false), wallMaterial);
  tissue.add(vessel);

  const fibres = [];
  for (let f = 0; f < 80; f++) {                       // collagen in the stroma
    const x = 70 + rnd() * 150, y = -190 + rnd() * 40, z = -90 + rnd() * 190, ph = rnd() * 6.28, am = 4 + rnd() * 9;
    let px = x, py = y, pz = z;
    for (let s = 1; s <= 22; s++) {
      const nx = x + Math.sin(s * 0.5 + ph) * am + (rnd() - 0.5) * 2, ny = y + s * 17, nz = z + Math.cos(s * 0.4 + ph) * am * 0.7;
      fibres.push(px, py, pz, nx, ny, nz); px = nx; py = ny; pz = nz;
    }
  }
  const fibreMaterial = lineSegments(tissue, fibres, 0xb9c1cc, 0.55);

  // lines from a selected macrophage to its neighbors
  const MAX_LINKS = 14;
  const linkGeometry = new THREE.BufferGeometry();
  linkGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_LINKS * 6), 3));
  linkGeometry.setDrawRange(0, 0);
  const linkMaterial = new THREE.LineBasicMaterial({ color: 0x111418, transparent: true, opacity: 0, depthTest: false });
  const linked = new Set();
  const linkLines = new THREE.LineSegments(linkGeometry, linkMaterial);
  linkLines.frustumCulled = false;                     // its vertices change with the selection
  tissue.add(linkLines);
  let linkCount = 0;
  function setLinks(i) {
    const arr = linkGeometry.attributes.position.array, c = cells[i], found = [];
    cells.forEach((o, j) => {
      if (j === i || o.t === RBC) return;
      const d = Math.hypot(o.x - c.x, o.y - c.y, o.z - c.z);
      if (d < c.r + o.r + 9) found.push([d, j]);
    });
    found.sort((a, b) => a[0] - b[0]);
    linkCount = Math.min(MAX_LINKS, found.length);
    linked.clear();
    for (let k = 0; k < linkCount; k++) {
      const o = cells[found[k][1]];
      linked.add(found[k][1]);
      arr.set([c.x, c.y, c.z, o.x, o.y, o.z], k * 6);
    }
    linkGeometry.attributes.position.needsUpdate = true;
    linkGeometry.setDrawRange(0, linkCount * 2);
  }

  /* --------------------------------------------- scene: regulatory network (net) */

  const net = new THREE.Group();
  net.visible = false;
  scene.add(net);
  const HUB_POSITIONS = [[0, 34, 0], [-46, 6, -12], [44, -2, 10], [-20, -40, 24], [26, -44, -22], [-62, -38, -30], [66, 36, -26], [-34, 52, 30], [12, 8, 54], [70, -40, 36], [-8, -8, -58]];
  const MASTER_COUNT = 3;
  const MASTER_NAMES = ['TRPS1', 'Master regulator', 'Master regulator'];
  const COL_MASTER = [0.86, 0.34, 0.10], COL_REGULATOR = [0.15, 0.36, 0.70], COL_TARGET = [0.52, 0.60, 0.72], COL_OFF = [0.62, 0.66, 0.72];
  const hubs = HUB_POSITIONS.map((p, i) => ({ x: p[0], y: p[1], z: p[2], r: i < MASTER_COUNT ? 5.2 : 3.3 }));
  const targets = [], targetEdges = [], hubEdges = [];
  hubs.forEach((h, i) => {
    const count = 10 + Math.floor(rnd() * 12);
    for (let k = 0; k < count; k++) {
      const d = rdir(), rr = 11 + rnd() * 16, t = { x: h.x + d[0] * rr, y: h.y + d[1] * rr, z: h.z + d[2] * rr, r: 1.15 };
      targets.push(t);
      targetEdges.push(h.x, h.y, h.z, t.x, t.y, t.z);
      if (rnd() < 0.12) { const o = hubs[(i + 1 + Math.floor(rnd() * 4)) % hubs.length]; targetEdges.push(o.x, o.y, o.z, t.x, t.y, t.z); }
    }
  });
  [[0, 1], [0, 2], [1, 3], [2, 4], [3, 4], [1, 5], [2, 6], [0, 7], [0, 8], [2, 9], [1, 10], [4, 10], [7, 8], [3, 8]].forEach(([a, b]) => {
    hubEdges.push(hubs[a].x, hubs[a].y, hubs[a].z, hubs[b].x, hubs[b].y, hubs[b].z);
  });
  const netMesh = makeInstanced(hubs.length + targets.length);
  net.add(netMesh);
  {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion();
    hubs.concat(targets).forEach((n, i) => {
      setColor(netMesh, i, i < MASTER_COUNT ? COL_MASTER : i < hubs.length ? COL_REGULATOR : COL_TARGET);
      netMesh.userData.seed[i] = rnd();
      netMesh.setMatrixAt(i, m.compose(new V3(n.x, n.y, n.z), q, new V3(n.r, n.r, n.r)));
    });
  }
  const targetEdgeMaterial = lineSegments(net, targetEdges, 0x8a98aa, 0.5);
  const hubEdgeMaterial = lineSegments(net, hubEdges, 0x1d4f91, 0.85);
  const chromatin = [];
  for (let k = 0; k < 46; k++) {                       // loose chromatin fibres as a backdrop
    const d = rdir(), R = 90 + rnd() * 60, bx = d[0] * R, by = d[1] * R, bz = d[2] * R, ph = rnd() * 6;
    let qx = bx, qy = by, qz = bz;
    for (let s = 1; s <= 18; s++) {
      const tx = bx + Math.sin(s * 0.6 + ph) * 14 + s * d[1] * 5, ty = by + Math.cos(s * 0.5 + ph) * 14 - s * d[0] * 5, tz = bz + Math.sin(s * 0.4 + ph * 2) * 12;
      chromatin.push(qx, qy, qz, tx, ty, tz); qx = tx; qy = ty; qz = tz;
    }
  }
  const chromatinMaterial = lineSegments(net, chromatin, 0xb9c1cc, 0.35);

  /* ------------------------------------------------- scene: immune synapse (syn) */

  // One unit is roughly one nanometre here. The T cell is on +x, the tumor cell on -x.
  // The view is from inside the T cell, through its membrane, onto the face of the contact.
  const SYN = { R: 420, half: 7 };
  const membraneX = (rho) => SYN.half + (rho * rho) / (2 * SYN.R);   // T cell membrane position at distance rho from the axis
  const syn = new THREE.Group();
  syn.visible = false;
  scene.add(syn);
  const membraneGeometry = new THREE.SphereGeometry(SYN.R, 96, 64);
  const tCellMembrane = new THREE.Mesh(membraneGeometry, membraneMaterial([0.42, 0.58, 0.86], 0.2));
  tCellMembrane.position.set(SYN.R + SYN.half, 0, 0);
  const tumorMembrane = new THREE.Mesh(membraneGeometry, membraneMaterial([0.70, 0.66, 0.84], 1));
  tCellMembrane.renderOrder = 2;
  tumorMembrane.position.set(-(SYN.R + SYN.half), 0, 0);
  syn.add(tCellMembrane, tumorMembrane);

  const pairs = [];                                    // receptor-ligand pairs bridging the cleft
  function scatterPairs(count, kind, rMin, rMax) {
    for (let k = 0; k < count; k++) {
      for (let attempt = 0; attempt < 80; attempt++) {
        const a = rnd() * Math.PI * 2, rho = Math.sqrt(rMin * rMin + rnd() * (rMax * rMax - rMin * rMin)), y = Math.cos(a) * rho, z = Math.sin(a) * rho;
        if (pairs.every((p) => Math.hypot(p.y - y, p.z - z) > 8.5)) { pairs.push({ kind, y, z, rho, delay: rnd() }); break; }
      }
    }
  }
  scatterPairs(13, 'tcr', 0, 24);
  scatterPairs(22, 'pd1', 18, 62);
  const pd1Pairs = pairs.filter((p) => p.kind === 'pd1');
  const COL_TCR = [0.15, 0.36, 0.70], COL_PMHC = [0.45, 0.42, 0.62], COL_PD1 = [0.86, 0.34, 0.10], COL_PDL1 = [0.56, 0.20, 0.32], COL_ANTIBODY = [0.13, 0.58, 0.53];
  const synMesh = makeInstanced(pairs.length * 2 + pd1Pairs.length * 3);
  syn.add(synMesh);
  pairs.forEach((p, k) => {
    setColor(synMesh, k * 2, p.kind === 'tcr' ? COL_TCR : COL_PD1);
    setColor(synMesh, k * 2 + 1, p.kind === 'tcr' ? COL_PMHC : COL_PDL1);
  });
  pd1Pairs.forEach((p, j) => {
    const base = pairs.length * 2 + j * 3;
    for (let a = 0; a < 3; a++) setColor(synMesh, base + a, COL_ANTIBODY);
    // An antibody is drawn as three lobes that meet at a hinge: one Fab on PD-1, one free Fab, and the Fc.
    const tangent = new V3(0, -p.z / p.rho, p.y / p.rho), radial = new V3(0, p.y / p.rho, p.z / p.rho);
    const head = new V3(1.6, p.y, p.z), hinge = head.clone().addScaledVector(tangent, 6.5).add(new V3(2.5, 0, 0));
    p.lobes = [
      { from: hinge, to: head },
      { from: hinge, to: hinge.clone().add(tangent.clone().multiplyScalar(0.5).add(new V3(-0.9, 0, 0)).normalize().multiplyScalar(6.5)) },
      { from: hinge, to: hinge.clone().add(tangent.clone().multiplyScalar(0.9).add(new V3(0.45, 0, 0)).normalize().multiplyScalar(8)) },
    ];
    p.approach = radial.multiplyScalar(110).add(new V3(0, 25, -40));
  });

  /* -------------------------------------------------------------------- state */

  const S = {
    level: 'home', sel: -1, hover: -1, busy: false, look: 'light',
    space: 0, spaceGoal: 0, spaceFrom: 0, spaceStart: 0,      // 0 tissue, 1 expression space
    mr: -1, drug: 0, drugGoal: 0,                             // network: open regulator, drug on/off
    block: 0, blockGoal: 0,                                   // synapse: antibody on/off
    link: 0,                                                  // opacity of macrophage neighbor lines
    highlight: -1,                                            // cell type the tour is pointing out
  };
  const cam = { pos: new V3(), tgt: new V3(), yaw: 0, pitch: 0, fly: null };
  let W = 0, H = 0, aspect = 1.6, pixelRatio = 1;
  const narrow = () => aspect < 1.15;
  // Step back on tall, narrow screens. The full-screen film steps back less and lets the sides crop.
  const pullBack = () => (film.on ? Math.min(1.5, Math.max(1, 1.3 / aspect)) : Math.max(1, 1.3 / aspect));

  function setLevel(level) {
    S.level = level;
    root.dataset.level = level;
    tissue.visible = level === 'home' || level === 'cell';
    net.visible = level === 'net';
    syn.visible = level === 'syn';
  }
  function setBusy(busy) { S.busy = busy; root.dataset.busy = busy ? 'true' : 'false'; }

  /* ---------------------------------------------------------------- camera rig */

  function homeView() {
    const c = S.spaceGoal ? (narrow() ? [0, 10, 0] : [52, 16, 0]) : (narrow() ? [40, 46, 0] : [34, -4, 0]);
    const D = (S.spaceGoal ? 480 : 372) * pullBack() * (narrow() ? 1.22 : 1);
    return { pos: new V3(c[0], c[1] + 12, c[2] - D), tgt: new V3(c[0], c[1], c[2]) };
  }
  // Where a cell will be once any regrouping in progress has finished.
  function settled(i, out = new V3()) {
    const c = cells[i];
    if (c.t === RBC) return out.set(cur[i * 3], cur[i * 3 + 1], cur[i * 3 + 2]);
    return S.spaceGoal ? out.set(c.ex, c.ey, c.ez) : out.set(c.x, c.y, c.z);
  }
  function cellView(i) {
    const p = settled(i), R = cells[i].r;
    const d = clearestDirection(i, p, effectivePosition(new V3()).sub(p).normalize(), R * 6.2);
    const side = narrow() ? new V3() : new V3(-d.z, 0, d.x).multiplyScalar(R * 1.5);   // keep the cell clear of the panel
    return { pos: p.clone().addScaledVector(d, R * (narrow() ? 8 : 6.2)).add(new V3(0, R * 0.6, 0)), tgt: p.clone().add(side) };
  }
  // Of a few directions near the current one, the one from which fewest other cells hide cell i.
  const APPROACHES = [[0, 0], [0.45, 0], [-0.45, 0], [0, 0.45], [0.9, 0.2], [-0.9, 0.2], [0.45, 0.55], [-0.45, 0.55], [1.4, 0.3], [-1.4, 0.3], [0, 0.95]];
  function clearestDirection(i, p, base, reach) {
    const R = cells[i].r, d = new V3(), q = new V3(), best = base.clone();
    let bestScore = Infinity;
    for (const [yaw, pitch] of APPROACHES) {
      const cy = Math.cos(yaw), sy = Math.sin(yaw);
      d.set(base.x * cy + base.z * sy, base.y + pitch, -base.x * sy + base.z * cy).normalize();
      let score = Math.abs(yaw) * 0.5 + pitch * 0.3;
      for (let j = 0; j < N && score < bestScore; j++) {
        if (j === i || cells[j].t === RBC) continue;
        settled(j, q);
        const qx = q.x - p.x, qy = q.y - p.y, qz = q.z - p.z, along = qx * d.x + qy * d.y + qz * d.z;
        if (along <= 0 || along > reach) continue;
        const clear = cells[j].r * 0.9 + R * 0.6;
        if (qx * qx + qy * qy + qz * qz - along * along < clear * clear) score += 1;
      }
      if (score < bestScore) { bestScore = score; best.copy(d); }
    }
    return best;
  }
  const netView = () => ({ pos: new V3(0, 14, -190 * pullBack()), tgt: new V3(narrow() ? 0 : -22, 0, 0) });
  function regulatorView(i) {
    const h = hubs[i];
    return { pos: new V3(h.x + (narrow() ? 0 : 18), h.y + 10, h.z - 78 * pullBack()), tgt: new V3(h.x + (narrow() ? 0 : 14), h.y - 6, h.z) };
  }
  function synView() {
    const tgt = new V3(0, 4, 0), pos = tgt.clone().add(new V3(196, 70, -132).multiplyScalar(pullBack()));
    if (!narrow()) {                                    // slide the contact clear of the panel
      const right = new V3().subVectors(tgt, pos).normalize().cross(new V3(0, 1, 0)).normalize().multiplyScalar(-30);
      tgt.add(right); pos.add(right);
    }
    return { pos, tgt };
  }

  // Camera position after the visitor's orbit, a slow idle sway and the tour's camera move are applied.
  function effectivePosition(out) {
    const t = U.uTime.value, o = out.copy(cam.pos).sub(cam.tgt);
    let yaw = cam.yaw + (reduceMotion ? 0 : 0.05 * Math.sin(t * 0.23));
    const pitch = cam.pitch + (reduceMotion ? 0 : 0.02 * Math.sin(t * 0.31));
    if (tour.on && !reduceMotion) {
      const chapter = tour.list[tour.index], p = clamp(tour.elapsed / chapter.seconds, 0, 1);
      yaw += chapter.drift.yaw * p;
      o.multiplyScalar(1 - chapter.drift.dolly * p);
    }
    const cy = Math.cos(yaw), sy = Math.sin(yaw), x = o.x * cy + o.z * sy, z = -o.x * sy + o.z * cy;
    const cp = Math.cos(pitch), sp = Math.sin(pitch), y = o.y * cp - z * sp, z2 = o.y * sp + z * cp;
    return out.set(cam.tgt.x + x, cam.tgt.y + y, cam.tgt.z + z2);
  }
  function flyTo(view, ms, done) {
    effectivePosition(cam.pos); cam.yaw = 0; cam.pitch = 0;       // start from where the camera actually is
    cam.fly = { p0: cam.pos.clone(), t0: cam.tgt.clone(), p1: view.pos, t1: view.tgt, start: performance.now(), ms: reduceMotion ? 1 : ms, done };
  }
  function jumpTo(view) { cam.fly = null; cam.pos.copy(view.pos); cam.tgt.copy(view.tgt); cam.yaw = 0; cam.pitch = 0; }

  /* ------------------------------------------------------------ panels and UI */

  function setCard(copy, title) {
    ui.card.innerHTML = `<p class="xp-kicker"></p><h2></h2>${copy.body}`;
    ui.card.firstChild.textContent = copy.kicker;
    ui.card.children[1].textContent = title || copy.title;
    const plot = ui.card.querySelector('.xp-plot');
    if (plot) drawEnrichmentPlot(plot);
  }
  function setCrumb(parts) {
    ui.crumb.textContent = '';
    parts.forEach(([label, action], i) => {
      if (i) { const sep = document.createElement('span'); sep.textContent = '›'; sep.setAttribute('aria-hidden', 'true'); ui.crumb.appendChild(sep); }
      const node = document.createElement(action ? 'button' : 'b');
      node.textContent = label;
      if (action) { node.type = 'button'; node.addEventListener('click', () => { if (!S.busy) action(); }); }
      else node.setAttribute('aria-current', 'location');
      ui.crumb.appendChild(node);
    });
  }
  function setPressed(group, value) {
    group.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.value === String(value))));
  }

  // A schematic VIPER/GSEA-style plot: ranked signature, target positions, running enrichment score.
  function drawEnrichmentPlot(plot) {
    const w = plot.clientWidth || 340, h = 122, d = Math.min(window.devicePixelRatio || 1, 2);
    plot.width = w * d; plot.height = h * d; plot.style.height = `${h}px`;
    const c = plot.getContext('2d');
    c.scale(d, d);
    const dark = S.look === 'dark', fg = dark ? '#eef2f6' : '#111418', mut = dark ? '#a3adb8' : '#59616b', hot = dark ? '#ff9a5c' : '#c2410c', cool = dark ? '#8fbcf5' : '#1d4f91';
    let s = 91; const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    const up = [], down = [];
    for (let i = 0; i < 44; i++) up.push(r() ** 3.1);
    for (let i = 0; i < 20; i++) down.push(1 - r() ** 2.8);
    const hits = up.slice().sort((a, b) => a - b);
    c.strokeStyle = mut; c.lineWidth = 1; c.setLineDash([3, 3]); c.beginPath(); c.moveTo(0, 40); c.lineTo(w, 40); c.stroke(); c.setLineDash([]);
    c.strokeStyle = fg; c.lineWidth = 1.5; c.beginPath(); c.moveTo(0, 40);
    for (let x = 0, k = 0; x <= w; x += 2) { const u = x / w; while (k < hits.length && hits[k] <= u) k++; c.lineTo(x, 40 - (k / hits.length - u) * 52); }
    c.stroke();
    c.lineWidth = 1; c.strokeStyle = hot; for (const u of up) { c.beginPath(); c.moveTo(u * w, 46); c.lineTo(u * w, 60); c.stroke(); }
    const g = c.createLinearGradient(0, 0, w, 0); g.addColorStop(0, '#c2410c'); g.addColorStop(0.5, dark ? '#2a3038' : '#eceff2'); g.addColorStop(1, '#1d4f91');
    c.fillStyle = g; c.fillRect(0, 62, w, 9);
    c.strokeStyle = cool; for (const u of down) { c.beginPath(); c.moveTo(u * w, 73); c.lineTo(u * w, 87); c.stroke(); }
    c.font = '500 11px Inter, system-ui, sans-serif'; c.textBaseline = 'alphabetic'; c.fillStyle = mut;
    c.textAlign = 'left'; c.fillText('Higher in tumor-infiltrating Tregs', 0, 101);
    c.textAlign = 'right'; c.fillText('Higher in peripheral Tregs', w, 101); c.fillText('Enrichment score', w, 12);
    c.textAlign = 'left'; c.fillStyle = hot; c.fillRect(0, 109, 9, 9); c.fillStyle = fg; c.fillText('Activated targets', 14, 118);
    c.fillStyle = cool; c.fillRect(118, 109, 9, 9); c.fillStyle = fg; c.fillText('Repressed targets', 132, 118);
  }

  /* ------------------------------------------- markers (the way deeper) and labels */

  const marks = [];
  function addMark(label, position, visible, onClick) {
    const node = document.createElement(onClick ? 'button' : 'div');
    node.className = onClick ? 'xp-mark' : 'xp-label';
    if (onClick) {
      node.type = 'button';
      node.innerHTML = '<i aria-hidden="true"></i><span></span>';
      node.lastChild.textContent = typeof label === 'function' ? label() : label;
      node.addEventListener('click', (ev) => { ev.stopPropagation(); if (!S.busy) { explore(); onClick(); } });
    } else node.textContent = label;
    node.hidden = true;
    ui.layer.appendChild(node);
    marks.push({ node, label, position, visible: onClick ? () => !tour.on && visible() : visible, button: Boolean(onClick) });
  }
  const atCell = (i) => (v) => v.set(cur[i * 3], cur[i * 3 + 1], cur[i * 3 + 2]);
  const labelLift = new V3(0, 9, 0);
  const atSelection = (v) => v.set(cur[S.sel * 3], cur[S.sel * 3 + 1], cur[S.sel * 3 + 2]);
  const inTissue = () => S.level === 'home' && S.space < 0.02 && !S.spaceGoal;
  const selectedIs = (type) => S.level === 'cell' && S.sel >= 0 && cells[S.sel].t === type && !cam.fly;

  addMark('Regulatory T cell', atCell(FEATURED.treg), inTissue, () => focusCell(FEATURED.treg));
  addMark('Macrophage', atCell(FEATURED.mac), inTissue, () => focusCell(FEATURED.mac));
  addMark('CD8⁺ T cell', atCell(FEATURED.cd8), inTissue, () => focusCell(FEATURED.cd8));
  addMark('Enter the nucleus', atSelection, () => selectedIs(TREG), () => enterInner('net'));
  addMark('See the synapse', atSelection, () => selectedIs(CD8), () => enterInner('syn'));
  hubs.slice(0, MASTER_COUNT).forEach((h, i) => {
    addMark(MASTER_NAMES[i], (v) => v.set(h.x, h.y + h.r, h.z), () => S.level === 'net', () => openRegulator(i));
  });
  addMark(() => (S.drugGoal ? 'Remove the drug' : 'Apply the top-ranked drug'), (v) => v.set(-78, -52, 0), () => S.level === 'net', toggleDrug);
  addMark(() => (S.blockGoal ? 'Remove the antibody' : 'Add anti-PD-1'), (v) => v.set(4, 44, -36), () => S.level === 'syn', toggleBlockade);
  CLUSTER_LABELS.forEach(([name, x, y, z]) => addMark(name, (v) => v.set(x, y, z), () => S.level === 'home' && S.space > 0.9, null));
  addMark('Tumor cell membrane', (v) => v.set(-membraneX(86), -30, 80), () => S.level === 'syn', null);
  addMark('TCR–peptide–MHC', (v) => v.set(14, 6, 0), () => S.level === 'syn', null);
  addMark('PD-1–PD-L1', (v) => v.set(14, pd1Pairs[0].y, pd1Pairs[0].z), () => S.level === 'syn', null);
  // labels the tour shows as it goes
  addMark('Tumor nest', (v) => v.set(NEST.c[0] - 20, NEST.c[1] + NEST.r[1] * 0.86, NEST.c[2] - NEST.r[2] * 0.5), () => inChapter('tissue') && S.space < 0.02, null);
  addMark('Capillary', (v) => { const p = vesselCurve.getPoint(0.47); return v.set(p.x + 22, p.y, p.z - VESSEL_R); }, () => inChapter('tissue') && S.space < 0.02, null);
  addMark('Fibroblasts', (v) => { const p = onNest(norm([0.5, 0.82, -0.3]), 1.5); return v.set(p[0], p[1], p[2]); }, () => inChapter('tissue') && S.space < 0.02, null);
  addMark('CD8⁺ T cells', (v) => atCell(FEATURED.cd8)(v).add(labelLift), () => inChapter('margin') && !cam.fly, null);
  addMark('Regulatory T cells', (v) => v.set(aggregates[0][0], aggregates[0][1] + 16, aggregates[0][2]), () => inChapter('margin') && !cam.fly, null);
  hubs.slice(0, MASTER_COUNT).forEach((h, i) => {
    addMark(MASTER_NAMES[i], (v) => v.set(h.x, h.y + h.r + 5, h.z), () => inChapter('network', 'regulator', 'drug'), null);
  });
  function refreshMarkLabels() {
    for (const m of marks) if (typeof m.label === 'function') m.node.lastChild.textContent = m.label();
  }

  /* --------------------------------------------------------------- navigation */

  // Whatever is on screen is described by one small state object,
  //   { level, sel, space, mr, drug, block }
  // and navigate() travels from the current state to another: a camera flight within a
  // scene, or a dive and cross-fade when moving into or out of a cell.
  const isInner = (level) => level === 'net' || level === 'syn';

  function viewFor(st) {
    if (st.view) return st.view();
    if (st.level === 'cell') return cellView(st.sel);
    if (st.level === 'net') return st.mr >= 0 ? regulatorView(st.mr) : netView();
    if (st.level === 'syn') return synView();
    return homeView();
  }
  function commit(st, instant) {
    setLevel(st.level);
    S.sel = st.sel === undefined ? -1 : st.sel;
    S.mr = st.mr === undefined ? -1 : st.mr;
    S.hover = -1; ui.tip.hidden = true;
    S.drugGoal = st.drug ? 1 : 0; S.blockGoal = st.block ? 1 : 0;
    if (instant) { S.drug = S.drugGoal; S.block = S.blockGoal; }      // hidden behind the cross-fade
    const space = st.space ? 1 : 0;
    if (space !== S.spaceGoal) { S.spaceGoal = space; S.spaceFrom = S.space; S.spaceStart = performance.now(); }
    root.dataset.space = String(space);
    setPressed(ui.segSpace, space);
    if (S.sel >= 0 && cells[S.sel].t === MAC) setLinks(S.sel);
    refreshMarkLabels();
    renderPanels();
  }
  function navigate(st, opts = {}) {
    const from = S.level, crossing = from !== st.level && (isInner(from) || isInner(st.level));
    if (!crossing) {
      commit(st, false);
      if (!opts.stay) flyTo(viewFor(st), opts.ms || 1700);
      return;
    }
    setBusy(true);
    const anchor = st.sel >= 0 ? st.sel : S.sel;                       // the cell being entered or left
    const swap = () => swapScene(() => {
      commit(st, true);
      const view = viewFor(st);
      if (isInner(st.level)) jumpTo({ pos: view.pos.clone().add(new V3().subVectors(view.pos, view.tgt).setLength(70)), tgt: view.tgt });   // arrive still moving forward
      else if (anchor >= 0) { const p = settled(anchor); jumpTo({ pos: new V3(p.x, p.y + 2, p.z - cells[anchor].r * 2.2), tgt: p }); }      // pull back out of the cell
      else jumpTo(view);
      flyTo(view, 1600);
    });
    if (!isInner(from) && anchor >= 0 && !reduceMotion) {              // dive at the cell before the cut
      const p = settled(anchor), d = effectivePosition(new V3()).sub(p).normalize(), ms = from === 'home' ? 1500 : 900;
      flyTo({ pos: p.clone().addScaledVector(d, cells[anchor].r * 1.05), tgt: p }, ms);
      window.setTimeout(swap, ms - 380);
    } else swap();
  }
  // Cross-fade used when moving between the tissue and a scene inside a cell.
  function swapScene(change) {
    setBusy(true);
    ui.fade.classList.add('is-on');
    window.setTimeout(() => {
      change();
      window.requestAnimationFrame(() => {
        ui.fade.classList.remove('is-on');
        window.setTimeout(() => setBusy(false), reduceMotion ? 20 : 380);
      });
    }, reduceMotion ? 20 : 400);
  }

  // The panel and location trail for free exploration. During the tour the panel is the chapter caption.
  function renderPanels() {
    updateChrome();
    if (film.on) { setFilmText(tour.list[tour.index]); return; }
    if (tour.on) { setCard(tour.list[tour.index].caption); return; }
    const home = [CRUMB.home, goHome];
    if (S.level === 'home') {
      setCrumb([[CRUMB.home]]);
      setCard(S.spaceGoal ? COPY.expression : COPY.home);
    } else if (S.level === 'cell') {
      const t = cells[S.sel].t;
      setCrumb([home, [TYPES[t].name]]);
      setCard(COPY.cells[t]);
    } else if (S.level === 'net') {
      const cell = [TYPES[TREG].name, () => navigate({ level: 'cell', sel: S.sel })];
      if (S.mr >= 0) {
        setCrumb([home, cell, [CRUMB.net, () => navigate({ level: 'net', sel: S.sel, drug: S.drugGoal }, { ms: 1400 })], [MASTER_NAMES[S.mr]]]);
        setCard(COPY.mr, S.mr === 0 ? 'TRPS1' : 'Candidate master regulator');
      } else {
        setCrumb([home, cell, [CRUMB.net]]);
        setCard(S.drugGoal ? COPY.netDrug : COPY.net);
      }
    } else if (S.level === 'syn') {
      setCrumb([home, [TYPES[CD8].name, () => navigate({ level: 'cell', sel: S.sel })], [CRUMB.syn]]);
      setCard(S.blockGoal ? COPY.synBlocked : COPY.syn);
    }
  }

  // What the visitor can do. Each of these takes over from the tour.
  function goHome() { navigate({ level: 'home', space: 0 }); }
  function focusCell(i) { explore(); navigate({ level: 'cell', sel: i }); }
  function enterInner(level) { navigate({ level, sel: S.sel }); }
  function openRegulator(i) { navigate({ level: 'net', sel: S.sel, mr: i, drug: S.drugGoal }, { ms: 1400 }); }
  function toggleDrug() { navigate({ level: 'net', sel: S.sel, drug: !S.drugGoal }, { ms: 1400 }); }
  function toggleBlockade() { navigate({ level: 'syn', sel: S.sel, block: !S.blockGoal }, { stay: true }); }
  function goUp() {
    if (S.busy || tour.on) return;
    if (S.level === 'net') navigate(S.mr >= 0 ? { level: 'net', sel: S.sel, drug: S.drugGoal } : { level: 'cell', sel: S.sel }, { ms: 1400 });
    else if (S.level === 'syn') navigate({ level: 'cell', sel: S.sel });
    else if (S.level === 'cell') goHome();
  }
  function setSpace(goal) {
    if (S.busy || S.level !== 'home' || goal === S.spaceGoal) return;
    explore();
    navigate({ level: 'home', space: goal }, { ms: 2000 });
  }
  function setLook(look) {
    S.look = look;
    root.dataset.look = look;
    setPressed(ui.segLook, look);
    const L = LOOKS[look];
    U.uMode.value = look === 'dark' ? 1 : 0;
    U.uBg.value.set(L.bg.r, L.bg.g, L.bg.b);
    scene.fog.color.copy(L.bg);
    renderer.setClearColor(L.bg, 1);
    fibreMaterial.color.setHex(L.fibre); chromatinMaterial.color.setHex(L.fibre);
    targetEdgeMaterial.color.setHex(L.edge); hubEdgeMaterial.color.setHex(L.hubEdge); linkMaterial.color.setHex(L.link);
    wallMaterial.uniforms.uA.value.copy(L.wallA); wallMaterial.uniforms.uB.value.copy(L.wallB);
    const plot = ui.card.querySelector('.xp-plot');
    if (plot) drawEnrichmentPlot(plot);
  }

  ui.segSpace.addEventListener('click', (ev) => { const b = ev.target.closest('button'); if (b) setSpace(Number(b.dataset.value)); });
  ui.segLook.addEventListener('click', (ev) => { const b = ev.target.closest('button'); if (b) setLook(b.dataset.value); });

  /* ------------------------------------------------------------------ the tour */

  // The home page plays these chapters by itself, in a loop. A chapter is a state to travel to,
  // a caption, how long to stay, and a slow camera move while it is on screen. The visitor can
  // pause, jump to a chapter, or take over and explore; scrolling away pauses it too.
  function marginView() {
    const a = aggregates[0], b = aggregates[1], c = cells[FEATURED.cd8];
    const tgt = new V3((a[0] + b[0] + c.x) / 3, (a[1] + b[1] + c.y) / 3, (a[2] + b[2] + c.z) / 3);
    tgt.y -= 6;
    if (!narrow()) tgt.x += 30;                                           // keep the margin clear of the panel
    return { pos: new V3(tgt.x + 8, tgt.y + 12, tgt.z - 215 * pullBack()), tgt };
  }
  const CHAPTERS = [
    {
      key: 'tissue', seconds: 8, drift: { yaw: 0.2, dolly: 0.1 },
      state: () => ({ level: 'home' }),
      caption: COPY.tour.tissue,
    }, {
      key: 'margin', seconds: 9, drift: { yaw: -0.16, dolly: 0.1 }, highlight: CD8,
      state: () => ({ level: 'home', view: marginView }),
      caption: COPY.tour.margin,
    }, {
      key: 'synapse', seconds: 10, drift: { yaw: 0.14, dolly: 0.08 },
      state: () => ({ level: 'syn', sel: FEATURED.cd8 }),
      caption: COPY.tour.synapse,
    }, {
      key: 'blockade', seconds: 10, drift: { yaw: 0.14, dolly: 0.08 },
      state: () => ({ level: 'syn', sel: FEATURED.cd8, block: true }),
      caption: COPY.tour.blockade,
    }, {
      key: 'macrophage', seconds: 10, drift: { yaw: 0.3, dolly: 0.05 },
      state: () => ({ level: 'cell', sel: FEATURED.mac }),
      caption: COPY.tour.macrophage,
    }, {
      key: 'profile', seconds: 10, drift: { yaw: 0.24, dolly: 0.06 },
      state: () => ({ level: 'home', space: 1 }),
      caption: COPY.tour.profile,
    }, {
      key: 'treg', seconds: 9, drift: { yaw: 0.24, dolly: 0.12 },
      state: () => ({ level: 'cell', sel: FEATURED.treg }),
      caption: COPY.tour.treg,
    }, {
      key: 'network', seconds: 10, drift: { yaw: 0.34, dolly: 0.06 },
      state: () => ({ level: 'net', sel: FEATURED.treg }),
      caption: COPY.tour.network,
    }, {
      key: 'regulator', seconds: 10, drift: { yaw: 0.2, dolly: 0.04 },
      state: () => ({ level: 'net', sel: FEATURED.treg, mr: 0 }),
      caption: COPY.tour.regulator,
    }, {
      key: 'drug', seconds: 10, drift: { yaw: -0.3, dolly: 0.04 },
      state: () => ({ level: 'net', sel: FEATURED.treg, drug: true }),
      caption: COPY.tour.drug,
    },
  ];
  const tour = { on: false, paused: false, index: 0, elapsed: 0, list: CHAPTERS };
  let inView = true;                                    // enough of the scene is on screen to play
  const tourPlaying = () => tour.on && !tour.paused && inView && !document.hidden;
  const inChapter = (...keys) => tour.on && !S.busy && keys.includes(tour.list[tour.index].key);

  function startChapter(index) {
    effectivePosition(cam.pos); cam.yaw = 0; cam.pitch = 0;               // keep the camera where the last chapter left it
    tour.index = index; tour.elapsed = 0;
    const chapter = tour.list[index];
    S.highlight = chapter.highlight === undefined ? -1 : chapter.highlight;
    navigate(chapter.state(), { ms: film.on ? 1500 : 2200 });
  }
  function playTour(index) {                            // start, resume or jump
    if (S.busy) return;
    tour.on = true; tour.paused = false;
    startChapter(index === undefined ? tour.index : index);
  }
  function explore() {                                  // the visitor takes over
    if (!tour.on) return;
    effectivePosition(cam.pos); cam.yaw = 0; cam.pitch = 0;
    tour.on = false; tour.paused = false; S.highlight = -1;
    renderPanels();
  }
  function tickTour(dt) {
    if (!tourPlaying() || S.busy || cam.fly) return;                      // the clock runs once the chapter has arrived
    tour.elapsed += dt * (Number(root.dataset.speed) || 1);             // data-speed lets the tests fast-forward
    const chapter = tour.list[tour.index];
    if (film.on && tour.elapsed >= chapter.seconds - 0.5) ui.filmText.classList.remove('is-in');   // words leave just before the cut
    if (tour.elapsed < chapter.seconds) return;
    if (film.on && tour.index === tour.list.length - 1) exitFilm(true);
    else startChapter((tour.index + 1) % tour.list.length);
  }

  /* ------------------------------------------------------------------ the film */

  // A first visit opens with the story full screen: no panels, no controls beyond Skip, the words
  // set into the picture. It ends by settling into the page. Skipping, scrolling or Escape does the same.
  const FILM = [
    { key: 'tissue', seconds: 5.5, drift: { yaw: 0.3, dolly: 0.22 }, state: () => ({ level: 'home' }),
      line: 'A tumor is an ecosystem.', sub: 'Cancer cells, fibroblasts, blood vessels and immune cells share one tissue.' },
    { key: 'margin', seconds: 5.5, drift: { yaw: -0.26, dolly: 0.2 }, highlight: CD8, state: () => ({ level: 'home', view: marginView }),
      line: 'T cells arrive, and are held at the edge.', sub: 'CD8⁺ T cells wait in the stroma, beside FOXP3⁺ regulatory T cells.' },
    { key: 'synapse', seconds: 6, drift: { yaw: 0.22, dolly: 0.16 }, state: () => ({ level: 'syn', sel: FEATURED.cd8 }),
      line: 'Where a T cell meets its target, PD-1 applies the brake.', sub: 'PD-1 binds PD-L1 beside the T cell receptor and damps its signal.' },
    { key: 'blockade', seconds: 6, drift: { yaw: 0.22, dolly: 0.14 }, state: () => ({ level: 'syn', sel: FEATURED.cd8, block: true }),
      line: 'Checkpoint blockade releases it.', sub: 'Anti-PD-1 occupies PD-1. Yet many patients still do not respond.' },
    { key: 'macrophage', seconds: 5.5, drift: { yaw: 0.4, dolly: 0.1 }, state: () => ({ level: 'cell', sel: FEATURED.mac }),
      line: 'Other cells stand in the way.', sub: 'TREM2⁺ APOE⁺ C1Q⁺ macrophages mark kidney tumors that recur. Cell, 2021.' },
    { key: 'profile', seconds: 6, drift: { yaw: 0.3, dolly: 0.12 }, state: () => ({ level: 'home', space: 1 }),
      line: 'So we read every cell, one at a time.', sub: 'Single-cell RNA, T cell receptor and spatial data from clinical trials.' },
    { key: 'network', seconds: 6.5, drift: { yaw: 0.42, dolly: 0.12 }, state: () => ({ level: 'net', sel: FEATURED.treg }),
      line: 'Inside tumor regulatory T cells, a few proteins run the program.', sub: 'Seventeen candidate master regulators, found with ARACNe and VIPER. Cancer Cell, 2023.' },
    { key: 'regulator', seconds: 5.5, drift: { yaw: 0.26, dolly: 0.08 }, state: () => ({ level: 'net', sel: FEATURED.treg, mr: 0 }),
      line: 'Remove one, and tumors grow more slowly.', sub: 'TRPS1, confirmed by CRISPR screening in vivo.' },
    { key: 'drug', seconds: 6, drift: { yaw: -0.36, dolly: 0.08 }, state: () => ({ level: 'net', sel: FEATURED.treg, drug: true }),
      line: 'Then we find the drug that switches them off.', sub: 'Low-dose gemcitabine improved the response to anti-PD-1 in mice.' },
    { key: 'finale', seconds: 4.5, drift: { yaw: 0.2, dolly: -0.1 }, state: () => ({ level: 'home' }),
      line: 'Obradovic Lab', sub: 'Systems Biology and Precision Immuno-Oncology · Columbia University' },
  ];
  const film = { on: false, leaving: false, lookBefore: 'light' };

  function setFilmText(shot) {
    ui.filmText.classList.remove('is-in');
    ui.filmLine.textContent = shot.line;
    ui.filmSub.textContent = shot.sub;
    ui.filmText.classList.toggle('is-final', shot.key === 'finale');
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => { if (film.on) ui.filmText.classList.add('is-in'); }));
  }
  function enterFilm() {
    film.on = true; film.leaving = false; film.lookBefore = S.look;
    window.xpFilmStarted = true;
    try { window.sessionStorage.setItem('xp-film-seen', '1'); } catch (err) { /* private mode */ }
    docEl.classList.remove('xp-film-pending'); docEl.classList.add('xp-film-open');
    root.classList.add('is-film');
    setLook('dark');
    tour.list = FILM; tour.on = true; tour.paused = false; tour.index = 0; tour.elapsed = 0; S.highlight = -1;
    resize();
    commit(FILM[0].state(), true);
    jumpTo(viewFor(FILM[0].state()));
  }
  // Leave the film for the page. `ended` is true when it ran to the end; then nothing more plays by itself.
  function exitFilm(ended) {
    if (!film.on || film.leaving) return;
    film.leaving = true;
    setBusy(true);
    ui.filmText.classList.remove('is-in');
    ui.fade.classList.add('is-on');
    window.setTimeout(() => {
      film.on = false; film.leaving = false;
      root.classList.remove('is-film'); docEl.classList.remove('xp-film-open');
      setLook(film.lookBefore);
      tour.list = CHAPTERS; tour.index = 0; tour.elapsed = 0; tour.paused = false; S.highlight = -1;
      tour.on = !ended && !reduceMotion;
      resize();
      commit(CHAPTERS[0].state(), true);
      jumpTo(homeView());
      window.requestAnimationFrame(() => {
        ui.fade.classList.remove('is-on');
        window.setTimeout(() => setBusy(false), 420);
      });
    }, 520);
  }
  ui.skip.addEventListener('click', () => exitFilm(false));
  ui.watch.addEventListener('click', () => { if (!S.busy && !film.on) swapScene(enterFilm); });
  // Anything that reads as "let me get to the page" skips the film.
  window.addEventListener('wheel', (ev) => { if (film.on && ev.deltaY > 4) exitFilm(false); }, { passive: true });
  let touchY = null;
  window.addEventListener('touchstart', (ev) => { touchY = film.on ? ev.touches[0].clientY : null; }, { passive: true });
  window.addEventListener('touchmove', (ev) => { if (film.on && touchY !== null && touchY - ev.touches[0].clientY > 28) exitFilm(false); }, { passive: true });
  window.addEventListener('keydown', (ev) => {
    if (film.on && ['Escape', 'ArrowDown', 'PageDown', 'End', ' '].includes(ev.key)) { ev.preventDefault(); exitFilm(false); }
  });

  // Tour controls: play or pause, one segment per chapter, and a way into free exploration.
  CHAPTERS.forEach((chapter, i) => {
    const item = document.createElement('li'), button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-label', `Chapter ${i + 1} of ${CHAPTERS.length}: ${chapter.caption.title}`);
    button.title = chapter.caption.title;
    button.appendChild(document.createElement('i'));
    button.addEventListener('click', () => playTour(i));
    item.appendChild(button);
    ui.chapters.appendChild(item);
  });
  const chapterFills = Array.from(ui.chapters.querySelectorAll('i'));
  ui.play.addEventListener('click', () => {
    if (!tour.on) playTour(); else { tour.paused = !tour.paused; updateChrome(); }
  });
  ui.explore.addEventListener('click', () => { if (!S.busy) explore(); });

  function updateChrome() {
    const touring = tour.on, chapter = tour.list[tour.index];
    root.dataset.mode = film.on ? 'film' : touring ? 'tour' : 'explore';
    ui.film.hidden = !film.on;
    root.dataset.chapter = touring ? chapter.key : '';
    root.dataset.title = S.level === 'home' && !S.spaceGoal && (!touring || chapter.key === 'tissue') ? 'show' : 'hide';
    ui.segSpace.hidden = touring || S.level !== 'home';
    ui.crumb.hidden = touring || S.level === 'home';
    ui.chapters.hidden = !touring;
    ui.explore.hidden = !touring;
    ui.card.setAttribute('aria-live', touring ? 'off' : 'polite');        // do not announce every caption of an auto-playing tour
    const paused = !touring || tour.paused;
    ui.play.dataset.state = paused ? 'paused' : 'playing';
    ui.play.setAttribute('aria-label', !touring ? 'Resume the tour' : tour.paused ? 'Play the tour' : 'Pause the tour');
    ui.playLabel.textContent = touring ? '' : 'Resume the tour';
    ui.help.textContent = touring ? 'Plays by itself · Drag or select a cell to explore' : 'Drag to look around · Point at a cell · Select a marker';
    chapterFills.forEach((fill, i) => fill.parentNode.toggleAttribute('aria-current', touring && i === tour.index));
  }
  function updateTourProgress() {
    root.dataset.playing = tourPlaying() ? 'true' : 'false';
    if (!tour.on) return;
    const p = clamp(tour.elapsed / tour.list[tour.index].seconds, 0, 1);
    if (film.on) { ui.filmProgress.style.transform = `scaleX(${(tour.index + p) / tour.list.length})`; return; }
    chapterFills.forEach((fill, i) => { fill.style.transform = `scaleX(${i < tour.index ? 1 : i === tour.index ? p : 0})`; });
  }

  /* --------------------------------- pointer: drag to orbit, point to identify, click to select */

  const raycaster = new THREE.Raycaster(), pointerNdc = new THREE.Vector2();
  function pick(ev) {
    const rect = canvas.getBoundingClientRect();
    pointerNdc.set(((ev.clientX - rect.left) / rect.width) * 2 - 1, -((ev.clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(pointerNdc, camera);
    const o = raycaster.ray.origin, d = raycaster.ray.direction;
    let best = -1, bestT = Infinity;
    const test = (i, x, y, z, R) => {
      const ox = x - o.x, oy = y - o.y, oz = z - o.z, tca = ox * d.x + oy * d.y + oz * d.z;
      if (tca < 0) return;
      const d2 = ox * ox + oy * oy + oz * oz - tca * tca;
      if (d2 >= R * R) return;
      const t = tca - Math.sqrt(R * R - d2);
      if (t < bestT) { bestT = t; best = i; }
    };
    if (S.level === 'net') hubs.forEach((h, i) => test(i, h.x, h.y, h.z, h.r * 1.5));
    else if (S.level === 'home' || S.level === 'cell') for (let i = 0; i < N; i++) if (curR[i] > 0.5) test(i, cur[i * 3], cur[i * 3 + 1], cur[i * 3 + 2], curR[i]);
    return best;
  }
  function describe(i) {
    if (S.level === 'net') return i < MASTER_COUNT ? [i === 0 ? 'TRPS1' : 'Candidate master regulator', 'select to see its activity'] : ['Transcriptional regulator', 'network hub'];
    return [TYPES[cells[i].t].name, TYPES[cells[i].t].sub];
  }
  let drag = null, hoverEvent = null;
  canvas.addEventListener('pointerdown', (ev) => { if (!film.on) drag = { x: ev.clientX, y: ev.clientY, moved: false }; });
  window.addEventListener('pointerup', (ev) => {
    if (!drag) return;
    const wasDrag = drag.moved;
    drag = null;
    root.classList.remove('is-dragging');
    if (wasDrag || S.busy || ev.target !== canvas) return;
    const i = pick(ev);
    if (i < 0) return;
    if (S.level === 'net') { if (i < MASTER_COUNT) { explore(); openRegulator(i); } } else focusCell(i);
  });
  window.addEventListener('pointercancel', () => { drag = null; root.classList.remove('is-dragging'); });
  canvas.addEventListener('pointermove', (ev) => {
    if (drag) {
      const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
      if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 6) return;
      if (!drag.moved) { drag.moved = true; root.classList.add('is-dragging'); ui.tip.hidden = true; explore(); }
      else { cam.yaw = clamp(cam.yaw - dx * 0.006, -1.5, 1.5); cam.pitch = clamp(cam.pitch + dy * 0.004, -0.7, 0.7); }
      drag.x = ev.clientX; drag.y = ev.clientY;
      return;
    }
    if (ev.pointerType !== 'touch' && !film.on) hoverEvent = ev;      // resolved once per frame
  });
  canvas.addEventListener('pointerleave', () => { hoverEvent = null; S.hover = -1; ui.tip.hidden = true; root.classList.remove('is-hovering'); });
  function resolveHover() {
    const ev = hoverEvent;
    hoverEvent = null;
    if (!ev || S.busy || drag) return;
    const i = S.level === 'syn' ? -1 : pick(ev);
    S.hover = i;
    root.classList.toggle('is-hovering', i >= 0 && (S.level !== 'net' || i < MASTER_COUNT));
    if (i < 0) { ui.tip.hidden = true; return; }
    const [name, sub] = describe(i), rect = stage.getBoundingClientRect();
    ui.tip.textContent = name;
    const small = document.createElement('small'); small.textContent = sub; ui.tip.appendChild(small);
    ui.tip.hidden = false;
    ui.tip.style.transform = `translate(${Math.min(ev.clientX - rect.left + 14, rect.width - 200)}px, ${ev.clientY - rect.top + 16}px)`;
  }
  window.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && visible) goUp(); });

  /* -------------------------------------------------------------- per-frame work */

  const M = new THREE.Matrix4(), P = new V3(), SC = new V3(), Q = new THREE.Quaternion(), Q_IDENTITY = new THREE.Quaternion();
  const eye = new V3(), projected = new V3(), forward = new V3(), toMark = new V3(), A = new V3(), B = new V3();
  let lastSpace = -1;

  function updateTissue(force) {
    const m = S.space, t = U.uTime.value, glow = cellMesh.userData.glow, moved = force || m !== lastSpace, pulse = 0.35 + 0.3 * Math.sin(t * 3), showFeatured = inTissue() && !tour.on;
    const crawl = !reduceMotion && m < 1, pointOut = 0.32 + 0.16 * Math.sin(t * 2.2);
    for (let i = 0; i < N; i++) {
      const c = cells[i];
      if (c.t === RBC) {
        const pt = vesselCurve.getPoint((c.u + t * 0.012 * c.w) % 1), k = 1 - ease(m * 2.2);
        P.set(pt.x + c.off[0], pt.y + c.off[1], pt.z + c.off[2]);
        cellMesh.setMatrixAt(i, M.compose(P, Q.setFromAxisAngle(c.spin, t * c.w + c.seed * 6), SC.set(c.sx * k, c.sy * k, c.sz * k)));
        cur[i * 3] = P.x; cur[i * 3 + 1] = P.y; cur[i * 3 + 2] = P.z; curR[i] = k > 0.5 ? c.r : 0;
      } else if (moved || (crawl && (c.t === CD8 || c.t === TREG))) {
        const e = ease((m - c.delay * 0.3) / 0.7);
        const shrink = c.t === TUMOR ? 0.72 : c.t === MAC ? 0.6 : 0.2, r = c.r + (3.4 - c.r) * e * shrink, f = r / c.r;
        P.set(c.x + (c.ex - c.x) * e, c.y + (c.ey - c.y) * e, c.z + (c.ez - c.z) * e);
        if (crawl && (c.t === CD8 || c.t === TREG) && i !== S.sel) {       // lymphocytes are motile: a slow crawl in place
          const k = 1.5 * (1 - e), s = c.seed * 40;
          P.x += Math.sin(t * 0.5 + s) * k; P.y += Math.sin(t * 0.43 + s * 1.7) * k; P.z += Math.cos(t * 0.37 + s * 0.6) * k;
        }
        SC.set(c.sx + (c.r - c.sx) * e, c.sy + (c.r - c.sy) * e, c.sz + (c.r - c.sz) * e).multiplyScalar(f);
        cellMesh.setMatrixAt(i, M.compose(P, Q.copy(Q_IDENTITY).slerp(c.q, 1 - e), SC));
        cur[i * 3] = P.x; cur[i * 3 + 1] = P.y; cur[i * 3 + 2] = P.z; curR[i] = r;
      }
      glow[i] = i === S.hover ? 1 : i === S.sel ? 0.55 : c.t === S.highlight ? pointOut : (showFeatured && (i === FEATURED.treg || i === FEATURED.mac || i === FEATURED.cd8)) ? pulse : (S.link > 0.05 && linked.has(i)) ? 0.5 * S.link : 0;
    }
    cellMesh.instanceMatrix.needsUpdate = true;
    cellMesh.geometry.attributes.aGlow.needsUpdate = true;
    lastSpace = m;
    const structure = 1 - ease(m * 1.8);                 // vessel and collagen fade out in expression space
    wallMaterial.uniforms.uOp.value = structure; vessel.visible = structure > 0.01; fibreMaterial.opacity = 0.55 * structure;
    const linkGoal = S.level === 'cell' && S.sel >= 0 && cells[S.sel].t === MAC ? 0.9 : 0;
    S.link += (linkGoal - S.link) * 0.08; linkMaterial.opacity = S.link * 0.75;
  }

  function updateNetwork() {
    const t = U.uTime.value, glow = netMesh.userData.glow, d = ease(S.drug);
    for (let i = 0; i < MASTER_COUNT; i++) {
      const h = hubs[i], r = h.r * (1 - 0.32 * d);
      setColor(netMesh, i, [COL_MASTER[0] + (COL_OFF[0] - COL_MASTER[0]) * d, COL_MASTER[1] + (COL_OFF[1] - COL_MASTER[1]) * d, COL_MASTER[2] + (COL_OFF[2] - COL_MASTER[2]) * d]);
      netMesh.setMatrixAt(i, M.compose(P.set(h.x, h.y, h.z), Q_IDENTITY, SC.set(r, r, r)));
      glow[i] = (S.hover === i ? 1 : S.mr === i ? 0.6 : 0.3 + 0.25 * Math.sin(t * 3 + i)) * (1 - d);
    }
    for (let i = MASTER_COUNT; i < hubs.length; i++) glow[i] = S.hover === i ? 0.5 : 0;
    netMesh.instanceMatrix.needsUpdate = true;
    netMesh.geometry.attributes.aColor.needsUpdate = true;
    netMesh.geometry.attributes.aGlow.needsUpdate = true;
    hubEdgeMaterial.opacity = 0.85 - 0.45 * d;
  }

  function lobe(index, from, to, thickness, scale) {
    P.copy(from).add(to).multiplyScalar(0.5);
    B.copy(to).sub(from);
    const len = B.length();
    Q.setFromUnitVectors(X_AXIS, B.normalize());
    synMesh.setMatrixAt(index, M.compose(P, Q, SC.set((len / 2 + 0.5) * scale, thickness * scale, thickness * scale)));
  }
  function updateSynapse() {
    const b = S.block, t = U.uTime.value, jitter = reduceMotion ? 0 : 0.7;
    pairs.forEach((p, k) => {
      const xm = membraneX(p.rho);
      p.jy = Math.sin(t * 0.9 + p.delay * 40) * jitter; p.jz = Math.cos(t * 0.8 + p.delay * 31) * jitter;   // membrane proteins diffuse
      const y = p.y + p.jy, z = p.z + p.jz;
      lobe(k * 2, A.set(xm, y, z), B.set(0.4, y, z).clone(), 2.3, 1);                               // T cell side: TCR or PD-1
      const reach = p.kind === 'pd1' ? 1 - 0.5 * ease((b - p.delay * 0.4) / 0.6) : 1;               // PD-L1 lets go when blocked
      lobe(k * 2 + 1, A.set(-xm, y, z), B.set(-xm + (xm - 0.4) * reach, y, z).clone(), 2.3, 1);
    });
    pd1Pairs.forEach((p, j) => {
      const e = ease((b - p.delay * 0.4) / 0.6), base = pairs.length * 2 + j * 3, grow = Math.min(1, e * 2.5);
      for (let a = 0; a < 3; a++) {
        const L = p.lobes[a];
        A.copy(L.from).addScaledVector(p.approach, 1 - e); A.y += p.jy; A.z += p.jz;
        B.copy(L.to).addScaledVector(p.approach, 1 - e); B.y += p.jy; B.z += p.jz;
        lobe(base + a, A, B.clone(), 1.5, grow);
      }
    });
    synMesh.instanceMatrix.needsUpdate = true;
    tCellMembrane.material.uniforms.uGlow.value = ease(b);
  }

  function placeMarks() {
    camera.getWorldDirection(forward);
    for (const m of marks) {
      if (!m.visible()) { if (!m.node.hidden) m.node.hidden = true; continue; }
      m.position(projected);
      if (toMark.copy(projected).sub(eye).dot(forward) < 1) { m.node.hidden = true; continue; }
      projected.project(camera);
      const x = (projected.x * 0.5 + 0.5) * W, y = (-projected.y * 0.5 + 0.5) * H;
      if (x < -40 || x > W + 40 || y < 30 || y > H - 10) { m.node.hidden = true; continue; }
      m.node.hidden = false;
      m.node.style.transform = m.button ? `translate(${x - 7}px, ${y - 13}px)` : `translate(-50%, -50%) translate(${x}px, ${y}px)`;
    }
  }

  const clockStart = performance.now();
  let running = false, visible = true, frameAverage = 16, slowFrames = 0, lastFrame = 0, firstFrame = true;
  function approach(key, goalKey, seconds, dt) {
    if (S[key] === S[goalKey]) return;
    const step = reduceMotion ? 1 : dt / seconds;
    S[key] = S[goalKey] > S[key] ? Math.min(S[goalKey], S[key] + step) : Math.max(S[goalKey], S[key] - step);
  }
  function frame(now) {
    if (!running) return;
    const dt = lastFrame ? Math.min(0.1, (now - lastFrame) / 1000) : 0.016;
    lastFrame = now;
    U.uTime.value = (now - clockStart) / 1000;
    if (S.space !== S.spaceGoal) {
      const u = reduceMotion ? 1 : (now - S.spaceStart) / 2600;
      S.space = u >= 1 ? S.spaceGoal : S.spaceFrom + (S.spaceGoal - S.spaceFrom) * u;
    }
    approach('drug', 'drugGoal', 1.2, dt);
    approach('block', 'blockGoal', 2.2, dt);
    tickTour(dt);
    if (cam.fly) {
      const F = cam.fly, k = clamp((now - F.start) / F.ms, 0, 1), e = ease(k);
      cam.pos.lerpVectors(F.p0, F.p1, e); cam.tgt.lerpVectors(F.t0, F.t1, e);
      if (k >= 1) { cam.fly = null; if (F.done) F.done(); }
    }
    if (tissue.visible) updateTissue(false);
    if (net.visible) updateNetwork();
    if (syn.visible) updateSynapse();

    effectivePosition(eye);
    camera.position.copy(eye);
    camera.lookAt(cam.tgt);
    const D = eye.distanceTo(cam.tgt), inner = S.level === 'net' || S.level === 'syn';
    const near = inner ? D * 0.85 : D * 0.5, far = S.level === 'net' ? D + 430 : S.level === 'syn' ? D + 300 : D + (S.level === 'cell' ? 210 : 340);
    U.uFog.value.set(near, far); scene.fog.near = near; scene.fog.far = far;
    if (S.look === 'dark') post.render(film.on ? 0.75 : 0); else renderer.render(scene, camera);
    resolveHover();
    placeMarks();
    updateTourProgress();

    if (firstFrame) { firstFrame = false; root.classList.add('is-ready'); }
    // Drop the render resolution if this device cannot keep up.
    frameAverage += (dt * 1000 - frameAverage) * 0.05;
    slowFrames = frameAverage > 30 ? slowFrames + 1 : 0;
    if (slowFrames > 90 && pixelRatio > 1) { pixelRatio = Math.max(1, pixelRatio - 0.5); renderer.setPixelRatio(pixelRatio); renderer.setSize(W, H, false); post.size(); slowFrames = 0; }
    window.requestAnimationFrame(frame);
  }
  function setRunning(shouldRun) {
    if (shouldRun === running) return;
    running = shouldRun;
    if (running) { lastFrame = 0; window.requestAnimationFrame(frame); }
  }

  /* ----------------------------------------------------------------- lifecycle */

  function resize() {
    W = stage.clientWidth; H = stage.clientHeight;
    if (!W || !H) return;
    aspect = W / H;
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(W, H, false);
    camera.aspect = aspect;
    if (film.on) {                                      // in the film the picture sits higher, clear of the words
      const lift = narrow() ? 0.3 : 0.2;
      camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan((1 + lift) * Math.tan(THREE.MathUtils.degToRad(BASE_FOV / 2))));
      camera.setViewOffset(W, H * (1 + lift), 0, H * lift, W, H);
    } else { camera.fov = BASE_FOV; camera.clearViewOffset(); }
    camera.updateProjectionMatrix();
    post.size();
    if (S.level === 'home' && !cam.fly) jumpTo(tour.on ? viewFor(tour.list[tour.index].state()) : homeView());
  }
  let resizeTimer = 0;
  window.addEventListener('resize', () => { window.clearTimeout(resizeTimer); resizeTimer = window.setTimeout(resize, 150); });
  // The scene only runs while most of it is on screen: scrolling down to the news freezes it,
  // and with it the tour; scrolling back picks up where it stopped.
  document.addEventListener('visibilitychange', () => setRunning(inView && !document.hidden));
  if ('IntersectionObserver' in window) {
    new IntersectionObserver((entries) => {
      inView = entries[0].intersectionRatio >= 0.4; visible = inView;
      setRunning(inView && !document.hidden);
      if (!inView) updateTourProgress();
    }, { threshold: [0, 0.4, 0.6] }).observe(stage);
  }
  canvas.addEventListener('webglcontextlost', (ev) => { ev.preventDefault(); setRunning(false); root.classList.remove('is-ready'); useStaticFallback(); });

  pixelRatio = Math.min(window.devicePixelRatio || 1, window.innerWidth < 700 ? 1.5 : 2);
  for (const node of [ui.tools, ui.card, ui.dock]) node.hidden = false;
  setLevel('home');
  root.dataset.space = '0';
  setBusy(false);
  setLook('light');
  resize();
  ui.watch.hidden = reduceMotion;
  if (docEl.classList.contains('xp-film-pending') && !reduceMotion) enterFilm();     // a first visit opens with the film
  else {
    docEl.classList.remove('xp-film-pending');
    tour.on = !reduceMotion;                            // with "reduce motion" set, nothing plays until asked
    commit(CHAPTERS[0].state(), true);
  }
  updateTissue(true);
  updateNetwork();
  updateSynapse();
  setRunning(!document.hidden);
})();
