#!/usr/bin/env node
/**
 * resolve-ats.mjs
 *
 * Resolves the ATS + board slug for a list of companies by probing the
 * public, no-auth JSON feeds of the six ATSs that expose them:
 *   Greenhouse, Lever, Ashby, Workable, Recruitee, Personio.
 *
 * For each company it generates candidate slugs, probes every ATS, and
 * keeps the first slug that returns a valid feed with >= 1 open posting
 * (so dead/empty boards don't produce false positives).
 *
 * Output:
 *   - prints a ready-to-paste `const targets = [...]` array for resolved companies
 *   - prints an UNRESOLVED list (custom site / Workday / no public feed)
 *
 * Run: node resolve-ats.mjs           (Node 18+; uses global fetch)
 *      node resolve-ats.mjs > targets.js
 *
 * Notes:
 *   - Tune CONCURRENCY / sleep if you hit rate limits.
 *   - A company can legitimately be on a pullable ATS but show 0 live roles;
 *     re-run later or relax the ">=1 posting" check (see ACCEPT_EMPTY).
 */

const ACCEPT_EMPTY = false; // set true to accept boards with 0 live postings
const CONCURRENCY = 5;
const TIMEOUT_MS = 12000;

// ---- 1. Companies (deduplicated from your list) ----------------------------
const companies = [
  "Harnham", "Shypple", "Qualinx", "Neno", "Picnic", "PCN", "Swisscom",
  "DevOps Center Rotterdam", "Jumbo", "Optiver", "Thales",
  "Delft University of Technology", "Eventim Benelux", "Manychat",
  "A2G Consulting", "Tiqets", "YourExpats", "Wypoon Technologies", "QuantWare",
  "Stream", "Vitestro", "Adyen", "Leaseweb", "Guerrilla", "Catawiki",
  "DevOptix", "SkillLab", "AirBeamTV", "Fidamy", "Experiencegift",
  "Futures.Works", "BlockTech", "The Next Chapter", "Augmedit", "Uprent",
  "Incision", "Coolblue", "CrowdBuilding", "ITSync", "Speakap", "Dexter Energy",
  "Da Vinci", "Carboneers", "Profitap", "See Tickets", "myTomorrows",
  "Recharge", "Ace & Tate", "Vandebron", "Realworks", "Sam Media",
  "Wageningen University & Research", "Vio.com", "DataSnipper", "Databricks",
  "Carv", "Xelvin", "BESTSELLER", "Doctolib", "Siilo", "Inverid", "Monumental",
  "TOPIC", "Bitvavo", "Senergetics", "Apollo Agriculture", "IMC", "Monday Merch",
];

// ---- 2. Known overrides (verified by hand; skip probing for these) ---------
const overrides = {
  "Adyen":   { ats: "greenhouse", slug: "adyen" },
  "Bitvavo": { ats: "ashby",      slug: "bitvavo" },
  // Picnic is a custom careers site (jobs.picnic.app) - not pullable
  "Picnic":  { ats: "custom",     slug: null },
};

// ---- 3. Candidate slug generation ------------------------------------------
function slugCandidates(name) {
  const base = name.toLowerCase().trim();
  const noPunct = base.replace(/[.&'’]/g, "");
  const compact = noPunct.replace(/\s+/g, "");          // "acetate"
  const dashed = noPunct.replace(/\s+/g, "-");           // "ace-tate"
  const first = noPunct.split(/\s+/)[0];                 // "ace"
  const noSuffix = compact
    .replace(/(technologies|consulting|games|group|benelux|bv|nl)$/i, "");
  const set = new Set([compact, dashed, first, noSuffix].filter(Boolean));
  return [...set];
}

// ---- 4. ATS probes. Each returns true if the slug is a real, live board ----
const withTimeout = (url, opts = {}) => {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  return fetch(url, { ...opts, signal: ctrl.signal, redirect: "follow" })
    .finally(() => clearTimeout(t));
};

const probes = {
  async greenhouse(slug) {
    const r = await withTimeout(
      `https://boards-api.greenhouse.io/v1/boards/${slug}/jobs`);
    if (!r.ok) return false;
    const j = await r.json().catch(() => null);
    if (!j || !Array.isArray(j.jobs)) return false;
    return ACCEPT_EMPTY || j.jobs.length > 0;
  },
  async lever(slug) {
    const r = await withTimeout(
      `https://api.lever.co/v0/postings/${slug}?mode=json`);
    if (!r.ok) return false;
    const j = await r.json().catch(() => null);
    if (!Array.isArray(j)) return false;
    return ACCEPT_EMPTY || j.length > 0;
  },
  async ashby(slug) {
    const r = await withTimeout(
      `https://api.ashbyhq.com/posting-api/job-board/${slug}`);
    if (!r.ok) return false;
    const j = await r.json().catch(() => null);
    if (!j || !Array.isArray(j.jobs)) return false;
    return ACCEPT_EMPTY || j.jobs.length > 0;
  },
  async workable(slug) {
    const r = await withTimeout(
      `https://apply.workable.com/api/v1/widget/accounts/${slug}`);
    if (!r.ok) return false;
    const j = await r.json().catch(() => null);
    if (!j || !Array.isArray(j.jobs)) return false;
    return ACCEPT_EMPTY || j.jobs.length > 0;
  },
  async smartrecruiters(slug) {
    const r = await withTimeout(
      `https://api.smartrecruiters.com/v1/companies/${slug}/postings`);
    if (!r.ok) return false;
    const j = await r.json().catch(() => null);
    if (!j || !Array.isArray(j.content)) return false;
    return ACCEPT_EMPTY || j.content.length > 0;
  },
  async recruitee(slug) {
    const r = await withTimeout(`https://${slug}.recruitee.com/api/offers/`);
    if (!r.ok) return false;
    const j = await r.json().catch(() => null);
    if (!j || !Array.isArray(j.offers)) return false;
    return ACCEPT_EMPTY || j.offers.length > 0;
  },
  async personio(slug) {
    // Personio exposes an XML feed; we just check it parses and has a position.
    const r = await withTimeout(`https://${slug}.jobs.personio.com/xml`);
    if (!r.ok) return false;
    const text = await r.text().catch(() => "");
    if (!/<position>/i.test(text)) return false;
    return true;
  },
};

const ATS_ORDER = ["greenhouse", "lever", "ashby", "smartrecruiters", "recruitee", "workable", "personio"];

// ATSs your current buildUrl can fetch. Others need a case added (see note).
const BUILDURL_SUPPORTED = new Set(["greenhouse", "lever", "ashby", "smartrecruiters"]);

async function resolveOne(company) {
  if (overrides[company]) return { company, ...overrides[company] };
  for (const slug of slugCandidates(company)) {
    for (const ats of ATS_ORDER) {
      try {
        if (await probes[ats](slug)) return { company, ats, slug };
      } catch { /* network/abort -> try next */ }
    }
  }
  return { company, ats: null, slug: null };
}

// ---- 5. Run with simple concurrency ----------------------------------------
async function pool(items, size, fn) {
  const out = [];
  let i = 0;
  const workers = Array.from({ length: size }, async () => {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx]);
    }
  });
  await Promise.all(workers);
  return out;
}

(async () => {
  process.stderr.write(`Probing ${companies.length} companies...\n`);
  const results = await pool(companies, CONCURRENCY, resolveOne);

  const resolved = results.filter(r => r.ats && r.ats !== "custom");
  const unresolved = results.filter(r => !r.ats || r.ats === "custom");
  const pasteReady = resolved.filter(r => BUILDURL_SUPPORTED.has(r.ats));
  const needsCase  = resolved.filter(r => !BUILDURL_SUPPORTED.has(r.ats));

  const row = (r) => {
    const c = `'${r.company.replace(/'/g, "\\'")}',`.padEnd(34);
    const a = `ats: '${r.ats}',`.padEnd(22);
    return `  { company: ${c} ${a} slug: '${r.slug}' },`;
  };

  console.log("// Auto-resolved by resolve-ats.mjs on " + new Date().toISOString());
  console.log("// --- PASTE-READY: works with your current buildUrl -----------------");
  console.log("const targets = [");
  for (const r of pasteReady.sort((a, b) => a.company.localeCompare(b.company))) {
    console.log(row(r));
  }
  console.log("];\n");

  if (needsCase.length) {
    console.log("// --- NEEDS buildUrl CASE: recruitee/workable/personio -------------");
    console.log("// Add these to targets ONLY after adding the matching buildUrl case");
    console.log("// (and make sure your downstream parser handles their JSON shape):");
    for (const r of needsCase.sort((a, b) => a.company.localeCompare(b.company))) {
      console.log(row(r));
    }
    console.log("");
  }

  console.log("// --- UNRESOLVED: custom site / Workday / no public feed / no live roles:");
  for (const r of unresolved.sort((a, b) => a.company.localeCompare(b.company))) {
    console.log(`//   ${r.company}`);
  }
  process.stderr.write(
    `\nDone. Paste-ready ${pasteReady.length}, needs-case ${needsCase.length}, ` +
    `unresolved ${unresolved.length}.\n`);
})();
