import { createServer } from "node:http";
import { readFile, writeFile, mkdir, stat } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = fileURLToPath(new URL(".", import.meta.url));
const publicDir = join(rootDir, "public");
const dataDir = join(rootDir, "data");
const dbPath = join(dataDir, "gsil-db.json");
const port = Number(process.env.PORT || 4174);

const prismLabels = {
  P: "Performance",
  R: "Risk Profile",
  I: "Integration",
  S: "Score & Value",
  M: "Market Fit"
};

const standardWeights = { P: 0.25, R: 0.15, I: 0.2, S: 0.25, M: 0.15 };
const specialistWeights = { P: 0.15, R: 0.1, I: 0.35, S: 0.15, M: 0.25 };

const sourceTemplates = [
  { title: "Margin expansion in managed services", type: "Financial", sentiment: "Positive", dimension: "S", impact: 7, source: "Economic Times", summary: "Recent coverage points to improving margin discipline and healthier large-deal execution." },
  { title: "Delivery delay noted by account team", type: "Operational", sentiment: "Negative", dimension: "P", impact: 6, source: "Internal incident feed", summary: "A delivery milestone slipped and the account team requested a tighter weekly remediation cadence." },
  { title: "Cloud integration certification renewed", type: "Operational", sentiment: "Positive", dimension: "I", impact: 8, source: "NASSCOM Reports", summary: "The vendor renewed a relevant cloud and API integration certification for travel technology workloads." },
  { title: "Workforce churn rising in delivery unit", type: "People", sentiment: "Negative", dimension: "P", impact: 5, source: "LinkedIn Workforce", summary: "Public workforce data suggests rising attrition in a delivery-heavy function." },
  { title: "Compliance process improvement disclosed", type: "Risk", sentiment: "Positive", dimension: "R", impact: 6, source: "Business Standard", summary: "The vendor disclosed investments in compliance automation and governance controls." }
];

const seed = {
  meta: {
    nextId: 1000,
    lastSchedulerRun: null,
    schedulerMode: "demo",
    generatedAt: new Date().toISOString()
  },
  vendors: [
    {
      id: "tcs",
      name: "TCS",
      category: "Strategic Technology",
      tier: "Strategic",
      schedule: "Daily",
      lastPull: "Today 02:01",
      nextPull: "Tomorrow 02:00",
      status: "green",
      specialist: false,
      dimensions: { P: 8.6, R: 7.4, I: 8.1, S: 8.8, M: 8.0 },
      history: [8.1, 8.2, 8.4, 8.3, 8.5, 8.4]
    },
    {
      id: "infosys",
      name: "Infosys",
      category: "Digital Services",
      tier: "Core",
      schedule: "Weekly",
      lastPull: "Yesterday 02:00",
      nextPull: "Monday 02:00",
      status: "amber",
      specialist: false,
      dimensions: { P: 7.8, R: 6.9, I: 7.5, S: 7.7, M: 7.3 },
      history: [7.9, 7.8, 7.7, 7.6, 7.5, 7.4]
    },
    {
      id: "sabrelink",
      name: "SabreLink Labs",
      category: "GDS Integration Specialist",
      tier: "Specialist",
      schedule: "Daily",
      lastPull: "Today 02:03",
      nextPull: "Tomorrow 02:00",
      status: "green",
      specialist: true,
      dimensions: { P: 6.9, R: 6.6, I: 9.2, S: 6.8, M: 8.9 },
      history: [7.2, 7.4, 7.5, 7.7, 7.9, 8.2]
    },
    {
      id: "globex",
      name: "Globex BPO",
      category: "Operations Partner",
      tier: "Watchlist",
      schedule: "Manual",
      lastPull: "3 days ago",
      nextPull: "Manual only",
      status: "red",
      specialist: false,
      dimensions: { P: 5.9, R: 5.7, I: 6.1, S: 6.5, M: 6.2 },
      history: [7.2, 6.9, 6.7, 6.5, 6.2, 6.0]
    }
  ],
  sources: [
    { id: 1, name: "Economic Times", url: "https://economictimes.indiatimes.com", category: "Financial News", confidence: "High", active: true },
    { id: 2, name: "NASSCOM Reports", url: "https://nasscom.in", category: "Industry Data", confidence: "High", active: true },
    { id: 3, name: "Moneycontrol", url: "https://moneycontrol.com", category: "Financial News", confidence: "High", active: true },
    { id: 4, name: "LinkedIn Workforce", url: "https://linkedin.com", category: "People Data", confidence: "Medium", active: true },
    { id: 5, name: "EPFO Data", url: "https://epfindia.gov.in", category: "Regulatory", confidence: "High", active: false },
    { id: 6, name: "Business Standard", url: "https://business-standard.com", category: "Business News", confidence: "Medium", active: true }
  ],
  signals: [
    { id: 101, vendorId: "tcs", title: "Revenue growth accelerates", source: "Moneycontrol", confidence: 92, type: "Financial", sentiment: "Positive", dimension: "S", impact: 8, summary: "TCS reported 12% revenue increase driven by digital transformation. Net profit rose 15% and margin commentary stayed stable.", status: "pending", createdAt: new Date().toISOString() },
    { id: 102, vendorId: "tcs", title: "Attrition rate rising", source: "LinkedIn Workforce", confidence: 66, type: "People", sentiment: "Negative", dimension: "P", impact: 7, summary: "Employee turnover rose to 15% against a lower peer average. Delivery continuity may need closer monitoring.", status: "pending", createdAt: new Date().toISOString() },
    { id: 103, vendorId: "infosys", title: "Compliance audit watch item", source: "Business Standard", confidence: 58, type: "Risk", sentiment: "Negative", dimension: "R", impact: 6, summary: "A regional compliance note references vendor governance controls that may require additional evidence from the account team.", status: "pending", createdAt: new Date().toISOString() },
    { id: 104, vendorId: "sabrelink", title: "New GDS connector certification", source: "NASSCOM Reports", confidence: 88, type: "Operational", sentiment: "Positive", dimension: "I", impact: 9, summary: "SabreLink Labs completed a new connector certification aligned with airline retailing integration standards.", status: "pending", createdAt: new Date().toISOString() },
    { id: 105, vendorId: "globex", title: "SLA breach cluster in Q2", source: "Internal incident feed", confidence: 94, type: "Operational", sentiment: "Negative", dimension: "P", impact: 9, summary: "Three P1 operations breaches were logged in a 30-day window. Remediation plan remains partially open.", status: "pending", createdAt: new Date().toISOString() },
    { id: 106, vendorId: "globex", title: "Unverified merger speculation", source: "Low confidence web source", confidence: 32, type: "Financial", sentiment: "Negative", dimension: "R", impact: 5, summary: "A low-confidence source claims the vendor is seeking consolidation. No credible publication has corroborated the report.", status: "pending", createdAt: new Date().toISOString() }
  ],
  internalInputs: [
    { id: 201, vendorId: "globex", dimension: "P", weight: 35, period: "2026-05", evidence: "SLA breach records added by Operations PMO.", when: "Today 09:14", createdAt: new Date().toISOString() }
  ],
  audit: [
    { id: 301, message: "System auto-pulled 26 vendor signals at 02:00 IST.", actor: "Scheduler", createdAt: new Date().toISOString() },
    { id: 302, message: "Procurement Head approved SabreLink certification with impact 9 on Integration.", actor: "Procurement Head", createdAt: new Date().toISOString() },
    { id: 303, message: "Globex BPO moved to red after internal SLA breach evidence.", actor: "PRISM Engine", createdAt: new Date().toISOString() }
  ]
};

let db = null;

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

async function loadDb() {
  if (db) return db;
  await mkdir(dataDir, { recursive: true });
  try {
    db = JSON.parse(await readFile(dbPath, "utf8"));
  } catch {
    db = clone(seed);
    normalizeDb();
    await saveDb();
  }
  normalizeDb();
  return db;
}

async function saveDb() {
  await writeFile(dbPath, `${JSON.stringify(db, null, 2)}\n`);
}

function normalizeDb() {
  db.meta ||= {};
  db.meta.nextId ||= 1000;
  db.audit ||= [];
  db.sources ||= [];
  db.signals ||= [];
  db.internalInputs ||= [];
  db.vendors.forEach((vendor) => {
    vendor.history ||= [scoreVendor(vendor)];
    vendor.status = scoreClass(scoreVendor(vendor));
  });
}

function nextId() {
  db.meta.nextId += 1;
  return db.meta.nextId;
}

function scoreVendor(vendor) {
  const weights = vendor.specialist ? specialistWeights : standardWeights;
  return Number(Object.entries(vendor.dimensions).reduce((sum, [key, value]) => sum + value * weights[key], 0).toFixed(2));
}

function scoreClass(score) {
  if (score >= 7.8) return "green";
  if (score >= 6.6) return "amber";
  return "red";
}

function findVendor(id) {
  return db.vendors.find((vendor) => vendor.id === id);
}

function addAudit(message, actor = "GSIL") {
  db.audit.unshift({
    id: nextId(),
    message,
    actor,
    createdAt: new Date().toISOString()
  });
}

function applyScoreChange(vendor, dimension, sentiment, impact) {
  const direction = sentiment === "Positive" ? 1 : -1;
  const delta = direction * (Number(impact) / 20);
  vendor.dimensions[dimension] = Number(Math.max(1, Math.min(10, vendor.dimensions[dimension] + delta)).toFixed(2));
  vendor.status = scoreClass(scoreVendor(vendor));
  vendor.history.push(scoreVendor(vendor));
}

function confidenceForSource(sourceName) {
  const source = db.sources.find((item) => item.name === sourceName);
  if (!source) return 55;
  if (source.confidence === "High") return randomInt(78, 96);
  if (source.confidence === "Medium") return randomInt(50, 74);
  return randomInt(25, 49);
}

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function updatePullTimes(vendor) {
  vendor.lastPull = "Just now";
  if (vendor.schedule === "Manual") {
    vendor.nextPull = "Manual only";
  } else if (vendor.schedule === "Daily") {
    vendor.nextPull = "Tomorrow 02:00";
  } else {
    vendor.nextPull = "Next week 02:00";
  }
}

function runSignalPull() {
  const activeSources = db.sources.filter((source) => source.active);
  const generated = [];
  db.vendors
    .filter((vendor) => vendor.schedule !== "Manual")
    .forEach((vendor, index) => {
      updatePullTimes(vendor);
      const template = sourceTemplates[(Date.now() + index) % sourceTemplates.length];
      const source = activeSources.find((item) => item.name === template.source) || activeSources[index % Math.max(activeSources.length, 1)];
      const sourceName = source?.name || template.source;
      const signal = {
        id: nextId(),
        vendorId: vendor.id,
        title: template.title,
        source: sourceName,
        confidence: confidenceForSource(sourceName),
        type: template.type,
        sentiment: template.sentiment,
        dimension: template.dimension,
        impact: template.impact,
        summary: `${vendor.name}: ${template.summary}`,
        status: "pending",
        createdAt: new Date().toISOString()
      };
      db.signals.unshift(signal);
      generated.push(signal);
    });
  db.meta.lastSchedulerRun = new Date().toISOString();
  addAudit(`Auto-pull generated ${generated.length} new pending signals from ${activeSources.length} active sources.`, "Scheduler");
  return generated;
}

function statePayload() {
  return {
    meta: db.meta,
    vendors: db.vendors.map((vendor) => ({
      ...vendor,
      score: scoreVendor(vendor),
      status: scoreClass(scoreVendor(vendor))
    })),
    sources: db.sources,
    signals: db.signals.filter((signal) => signal.status === "pending"),
    internalInputs: db.internalInputs,
    audit: db.audit,
    prismLabels,
    standardWeights,
    specialistWeights
  };
}

async function readJson(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw Object.assign(new Error("Invalid JSON body"), { statusCode: 400 });
  }
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(body);
}

function sendError(res, error) {
  sendJson(res, error.statusCode || 500, {
    error: error.statusCode ? error.message : "Internal server error"
  });
}

function notFound() {
  return Object.assign(new Error("Not found"), { statusCode: 404 });
}

async function handleApi(req, res, url) {
  await loadDb();
  const { pathname } = url;

  if (req.method === "GET" && pathname === "/api/state") {
    return sendJson(res, 200, statePayload());
  }

  if (req.method === "POST" && pathname === "/api/scheduler/run-pull") {
    const generated = runSignalPull();
    await saveDb();
    return sendJson(res, 200, { generated, state: statePayload() });
  }

  if (req.method === "PATCH" && pathname.startsWith("/api/vendors/")) {
    const id = pathname.split("/").at(-1);
    const body = await readJson(req);
    const vendor = findVendor(id);
    if (!vendor) throw notFound();
    if (body.schedule) {
      vendor.schedule = body.schedule;
      updatePullTimes(vendor);
      addAudit(`${vendor.name} schedule changed to ${vendor.schedule}.`, "Procurement Admin");
    }
    if (typeof body.specialist === "boolean") {
      vendor.specialist = body.specialist;
      vendor.status = scoreClass(scoreVendor(vendor));
      vendor.history.push(scoreVendor(vendor));
      addAudit(`${vendor.name} ${vendor.specialist ? "marked as" : "removed from"} Specialist Partner override.`, "Procurement Head");
    }
    await saveDb();
    return sendJson(res, 200, { vendor, state: statePayload() });
  }

  if (req.method === "POST" && pathname.match(/^\/api\/signals\/\d+\/approve$/)) {
    const id = Number(pathname.split("/")[3]);
    const body = await readJson(req);
    const signal = db.signals.find((item) => item.id === id && item.status === "pending");
    if (!signal) throw notFound();
    const vendor = findVendor(signal.vendorId);
    if (!vendor) throw notFound();
    signal.summary = body.summary || signal.summary;
    signal.dimension = body.dimension || signal.dimension;
    signal.impact = Number(body.impact || signal.impact);
    signal.status = "approved";
    signal.reviewedAt = new Date().toISOString();
    signal.reviewedBy = "Procurement Head";
    applyScoreChange(vendor, signal.dimension, signal.sentiment, signal.impact);
    addAudit(`${vendor.name}: approved "${signal.title}" with impact ${signal.impact} on ${prismLabels[signal.dimension]}.`, "Procurement Head");
    await saveDb();
    return sendJson(res, 200, { signal, vendor, state: statePayload() });
  }

  if (req.method === "POST" && pathname.match(/^\/api\/signals\/\d+\/reject$/)) {
    const id = Number(pathname.split("/")[3]);
    const body = await readJson(req);
    const signal = db.signals.find((item) => item.id === id && item.status === "pending");
    if (!signal) throw notFound();
    const vendor = findVendor(signal.vendorId);
    signal.status = "rejected";
    signal.rejectionReason = body.reason || "Rejected by reviewer.";
    signal.reviewedAt = new Date().toISOString();
    signal.reviewedBy = "Procurement Head";
    addAudit(`${vendor?.name || "Vendor"}: rejected "${signal.title}". Reason: ${signal.rejectionReason}`, "Procurement Head");
    await saveDb();
    return sendJson(res, 200, { signal, state: statePayload() });
  }

  if (req.method === "POST" && pathname === "/api/signals/bulk") {
    const body = await readJson(req);
    const affected = [];
    if (body.action === "approve-high") {
      db.signals.filter((signal) => signal.status === "pending" && signal.confidence >= 70).forEach((signal) => {
        const vendor = findVendor(signal.vendorId);
        if (vendor) applyScoreChange(vendor, signal.dimension, signal.sentiment, signal.impact);
        signal.status = "approved";
        signal.reviewedAt = new Date().toISOString();
        signal.reviewedBy = "Procurement Head";
        affected.push(signal);
      });
      addAudit(`Bulk approved ${affected.length} high confidence signals.`, "Procurement Head");
    } else if (body.action === "reject-low") {
      db.signals.filter((signal) => signal.status === "pending" && signal.confidence < 45).forEach((signal) => {
        signal.status = "rejected";
        signal.rejectionReason = "Low confidence source.";
        signal.reviewedAt = new Date().toISOString();
        signal.reviewedBy = "Procurement Head";
        affected.push(signal);
      });
      addAudit(`Bulk rejected ${affected.length} low confidence signals.`, "Procurement Head");
    } else {
      throw Object.assign(new Error("Unsupported bulk action"), { statusCode: 400 });
    }
    await saveDb();
    return sendJson(res, 200, { affected, state: statePayload() });
  }

  if (req.method === "POST" && pathname === "/api/sources") {
    const body = await readJson(req);
    if (!body.name || !body.url) throw Object.assign(new Error("Source name and URL are required"), { statusCode: 400 });
    const source = {
      id: nextId(),
      name: body.name.trim(),
      url: body.url.trim(),
      category: body.category || "Business News",
      confidence: body.confidence || "Medium",
      active: true
    };
    db.sources.unshift(source);
    addAudit(`${source.name} added to source library as ${source.confidence} confidence.`, "Source Admin");
    await saveDb();
    return sendJson(res, 201, { source, state: statePayload() });
  }

  if (req.method === "PATCH" && pathname.startsWith("/api/sources/")) {
    const id = Number(pathname.split("/").at(-1));
    const source = db.sources.find((item) => item.id === id);
    if (!source) throw notFound();
    const body = await readJson(req);
    if (typeof body.active === "boolean") source.active = body.active;
    if (body.confidence) source.confidence = body.confidence;
    addAudit(`${source.name} source toggled ${source.active ? "on" : "off"}.`, "Source Admin");
    await saveDb();
    return sendJson(res, 200, { source, state: statePayload() });
  }

  if (req.method === "POST" && pathname === "/api/internal-inputs") {
    const body = await readJson(req);
    const vendor = findVendor(body.vendorId);
    if (!vendor) throw notFound();
    const input = {
      id: nextId(),
      vendorId: vendor.id,
      dimension: body.dimension || "P",
      weight: Number(body.weight || 30),
      period: body.period || new Date().toISOString().slice(0, 7),
      evidence: body.evidence || "",
      when: "Just now",
      createdAt: new Date().toISOString()
    };
    const negative = /breach|risk|issue|delay|audit|failure|penalty/i.test(input.evidence);
    const delta = (negative ? -0.35 : 0.35) * (input.weight / 30);
    vendor.dimensions[input.dimension] = Number(Math.max(1, Math.min(10, vendor.dimensions[input.dimension] + delta)).toFixed(2));
    vendor.history.push(scoreVendor(vendor));
    vendor.status = scoreClass(scoreVendor(vendor));
    db.internalInputs.unshift(input);
    addAudit(`${vendor.name}: internal ${prismLabels[input.dimension]} evidence saved at ${input.weight}% weighting.`, "Integration Terminal");
    await saveDb();
    return sendJson(res, 201, { input, vendor, state: statePayload() });
  }

  if (req.method === "POST" && pathname === "/api/qbr") {
    const body = await readJson(req);
    const vendor = findVendor(body.vendorId) || db.vendors[0];
    const snapshot = {
      id: nextId(),
      vendor: vendor.name,
      score: scoreVendor(vendor),
      status: vendor.status,
      generatedAt: new Date().toISOString(),
      dimensions: vendor.dimensions,
      recentAudit: db.audit.slice(0, 5)
    };
    addAudit(`${vendor.name} QBR snapshot generated.`, "QBR Generator");
    await saveDb();
    return sendJson(res, 200, { snapshot, state: statePayload() });
  }

  throw notFound();
}

async function serveStatic(req, res, url) {
  const requestPath = url.pathname === "/" ? "/index.html" : decodeURIComponent(url.pathname);
  const filePath = normalize(join(publicDir, requestPath));
  if (!filePath.startsWith(publicDir)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }
  try {
    const info = await stat(filePath);
    if (!info.isFile()) throw notFound();
    const types = {
      ".html": "text/html; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".js": "text/javascript; charset=utf-8",
      ".json": "application/json; charset=utf-8"
    };
    res.writeHead(200, {
      "Content-Type": types[extname(filePath)] || "application/octet-stream"
    });
    createReadStream(filePath).pipe(res);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
  }
}

createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (url.pathname.startsWith("/api/")) {
      await handleApi(req, res, url);
    } else {
      await serveStatic(req, res, url);
    }
  } catch (error) {
    sendError(res, error);
  }
}).listen(port, () => {
  console.log(`GSIL full-stack app running at http://localhost:${port}`);
});
