const { useMemo, useState } = React;

const SERVICE_LEVELS = ["Standard", "Same Day Delivery"];
const NODES = [
  { id: "PHL", name: "Manila Hub", region: "PH", serviceLevels: SERVICE_LEVELS },
  { id: "PHB", name: "Cebu Hub", region: "PH", serviceLevels: SERVICE_LEVELS },
  { id: "PHM", name: "Davao Hub", region: "PH", serviceLevels: SERVICE_LEVELS },
  { id: "PHP", name: "Pampanga Hub", region: "PH", serviceLevels: SERVICE_LEVELS },
  { id: "PHA", name: "Cagayan Hub", region: "PH", serviceLevels: SERVICE_LEVELS },
];
const NEXT_STATIONS = [
  "SOC A - Bangna", "SOC B - Pathum Thani", "SOC C - Chonburi", "SOC D - Ayutthaya",
  "SOC E - Samut Prakan", "SOC F - Nakhon Pathom", "SOC G - Saraburi", "SOC H - Rayong",
];
const HUB_NAMES = ["Bang Kapi", "Lat Phrao", "Rama 2", "Sathorn", "Chatuchak", "Pak Kret", "Min Buri", "Din Daeng", "Khlong Toei", "Thonburi"];
const BUCKET_COLORS = ["#ee4d2d", "#1677ff", "#22a06b", "#8b5cf6", "#f59e0b"];
const LOAD_THRESHOLD = 18000;

let bucketSeq = 0;
let ruleSeq = 0;
const nextBucketId = () => `bucket-${++bucketSeq}`;
const nextRuleId = () => `rule-${++ruleSeq}`;
const groupKey = (station, minute) => `${station}__${minute}`;

function slug(value) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}

function parseTime(value) {
  const [h, m] = value.split(":").map(Number);
  return h * 60 + m;
}

function fmtTime(minute) {
  const h = Math.floor(minute / 60);
  const m = minute % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function fmtFull(value) {
  return value.toLocaleString("en-US");
}

function timeWithSec(timeStr) {
  if (!timeStr) return "";
  if (timeStr === "23:59") return "23:59:59";
  return timeStr + ":00";
}

function timeWithSecPlus1(timeStr) {
  // Add 1 second to the time. Used for next-interval start in list display.
  if (!timeStr) return "";
  const [h, m] = timeStr.split(":").map(Number);
  let total = h * 3600 + m * 60 + 1;
  if (total > 86399) total = 86399;
  const hh = Math.floor(total / 3600);
  const mm = Math.floor((total % 3600) / 60);
  const ss = total % 60;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
}

function deriveListIntervals(buckets) {
  const sorted = buckets.slice().sort((a, b) => parseTime(a.cotCutoff) - parseTime(b.cotCutoff));
  const result = [];
  for (let i = 0; i < sorted.length; i++) {
    const bucket = sorted[i];
    const isLast = i === sorted.length - 1;
    const startStr = i === 0 ? "00:00:00" : timeWithSecPlus1(sorted[i - 1].cotCutoff);
    const endStr = isLast ? "23:59:59" : timeWithSec(bucket.cotCutoff);
    const rule = isLast
      ? (bucket.rules.find(r => r.slaAddDays > 0) || bucket.rules[0])
      : (bucket.rules.find(r => !r.slaAddDays) || bucket.rules[0]);
    result.push({
      bucket,
      start: startStr,
      end: endStr,
      sla: timeWithSec(rule.slaTime),
      slaAddDays: rule.slaAddDays,
    });
  }
  return result;
}

function makeRule(start, end, slaTime, slaAddDays, maxProcessingTime) {
  return { id: nextRuleId(), start, end, slaTime, slaAddDays, maxProcessingTime: maxProcessingTime || "" };
}

function makeBucket(name, color, cotCutoff, rules) {
  return { id: nextBucketId(), name, color, cotCutoff, rules };
}

function defaultBuckets(serviceLevel) {
  if (serviceLevel === "Same Day Delivery") {
    return [
      makeBucket("SDD Before Noon", BUCKET_COLORS[0], "11:30", [makeRule("00:00", "11:30", "12:00", 0), makeRule("11:30", "23:59", "12:00", 1)]),
      makeBucket("SDD Afternoon", BUCKET_COLORS[1], "16:00", [makeRule("00:00", "16:00", "18:00", 0), makeRule("16:00", "23:59", "18:00", 1)]),
      makeBucket("SDD Late", BUCKET_COLORS[2], "23:59", [makeRule("00:00", "23:59", "23:59", 1)]),
    ];
  }
  // Standard
  return [
    makeBucket("STD Morning", BUCKET_COLORS[0], "10:00", [makeRule("00:00", "10:00", "14:00", 0), makeRule("10:00", "23:59", "14:00", 1)]),
    makeBucket("STD Midday", BUCKET_COLORS[1], "14:00", [makeRule("00:00", "14:00", "18:00", 0), makeRule("14:00", "23:59", "18:00", 1)]),
    makeBucket("STD Evening", BUCKET_COLORS[2], "18:00", [makeRule("00:00", "18:00", "23:59", 0), makeRule("18:00", "23:59", "23:59", 1)]),
    makeBucket("STD Next Day", BUCKET_COLORS[3], "23:59", [makeRule("00:00", "23:59", "23:59", 1)]),
  ];
}

function makeInitialConfigs() {
  const configs = {};
  for (const node of NODES) {
    configs[node.id] = {};
    for (const serviceLevel of node.serviceLevels) {
      configs[node.id][serviceLevel] = { buckets: defaultBuckets(serviceLevel), groupOverrides: {}, hubOverrides: {}, defaultBucketId: null };
      const last = configs[node.id][serviceLevel].buckets[configs[node.id][serviceLevel].buckets.length - 1];
      if (last) configs[node.id][serviceLevel].defaultBucketId = last.id;
    }
  }
  return configs;
}

function seededRandom(seedText) {
  let seed = 0;
  for (let i = 0; i < seedText.length; i++) seed += seedText.charCodeAt(i) * (i + 5);
  return () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
}

function generateHubRows(nodeId) {
  const rand = seededRandom(nodeId);
  const hubs = [];
  let hubCounter = 0;
  for (let minute = 0; minute < 24 * 60; minute += 30) {
    const wave = minute < 8 * 60 ? 1.65 : minute < 15 * 60 ? 1.2 : minute < 20 * 60 ? .85 : .55;
    for (const station of NEXT_STATIONS) {
      const stationBias = .65 + (NEXT_STATIONS.indexOf(station) % 4) * .18;
      const count = Math.max(0, Math.round((rand() * 5 + 1) * wave * stationBias));
      for (let i = 0; i < count; i++) {
        const ado = Math.round((18 + rand() * 95) * wave * stationBias);
        const id = `${nodeId}-LM${String(++hubCounter).padStart(4, "0")}`;
        hubs.push({
          id,
          name: HUB_NAMES[Math.floor(rand() * HUB_NAMES.length)],
          nextStation: station,
          cotMinute: minute,
          ado,
          orders30d: ado * 30,
        });
      }
    }
  }
  return hubs;
}

function autoAssign(cotMinute, buckets) {
  const sorted = buckets.slice().sort((a, b) => parseTime(a.cotCutoff) - parseTime(b.cotCutoff));
  for (const bucket of sorted) if (parseTime(bucket.cotCutoff) >= cotMinute) return bucket.id;
  return sorted[0]?.id || "";
}

function ruleSummary(rules) {
  if (!rules.length) return "No intervals";
  if (rules.length === 1) {
    const r = rules[0];
    return `${r.start} - ${r.end} -> ${r.slaTime}${r.slaAddDays ? ` +${r.slaAddDays}(d)` : ""}`;
  }
  return `${rules.length} intervals`;
}

function resolveHubBucket(hub, config) {
  const key = groupKey(hub.nextStation, hub.cotMinute);
  return config.hubOverrides[hub.id] || config.groupOverrides[key] || autoAssign(hub.cotMinute, config.buckets);
}

function computeSocSummary(hubs, config) {
  const bucketIds = config.buckets.map(b => b.id);
  const summaries = new Map();
  for (const hub of hubs) {
    if (!summaries.has(hub.nextStation)) {
      summaries.set(hub.nextStation, {
        station: hub.nextStation,
        hubs: 0,
        ado: 0,
        orders30d: 0,
        cots: new Set(),
        bucketAdo: Object.fromEntries(bucketIds.map(id => [id, 0])),
        bucketHubs: Object.fromEntries(bucketIds.map(id => [id, 0])),
        manualGroups: 0,
        manualHubs: 0,
      });
    }
    const summary = summaries.get(hub.nextStation);
    const bucketId = resolveHubBucket(hub, config);
    summary.hubs += 1;
    summary.ado += hub.ado;
    summary.orders30d += hub.orders30d;
    summary.cots.add(hub.cotMinute);
    summary.bucketAdo[bucketId] = (summary.bucketAdo[bucketId] || 0) + hub.ado;
    summary.bucketHubs[bucketId] = (summary.bucketHubs[bucketId] || 0) + 1;
    if (hub.id in config.hubOverrides) summary.manualHubs += 1;
  }
  for (const [key] of Object.entries(config.groupOverrides)) {
    const [station] = key.split("__");
    if (summaries.has(station)) summaries.get(station).manualGroups += 1;
  }
  return Array.from(summaries.values()).map(summary => {
    const bucketLoads = bucketIds
      .map(id => ({ id, ado: summary.bucketAdo[id] || 0, hubs: summary.bucketHubs[id] || 0 }))
      .filter(x => x.ado > 0);
    const lowLoads = bucketLoads.filter(x => x.ado < LOAD_THRESHOLD);
    const cotList = Array.from(summary.cots).sort((a, b) => a - b);
    return { ...summary, bucketLoads, lowLoads, cotMin: cotList[0], cotMax: cotList[cotList.length - 1] };
  }).sort((a, b) => b.ado - a.ado);
}

function computeCotGroupsForStation(hubs, station, config) {
  const groups = new Map();
  for (const hub of hubs.filter(h => h.nextStation === station)) {
    if (!groups.has(hub.cotMinute)) {
      groups.set(hub.cotMinute, { station, minute: hub.cotMinute, time: fmtTime(hub.cotMinute), hubs: [], ado: 0, orders30d: 0 });
    }
    const group = groups.get(hub.cotMinute);
    group.hubs.push(hub);
    group.ado += hub.ado;
    group.orders30d += hub.orders30d;
  }
  return Array.from(groups.values()).sort((a, b) => a.minute - b.minute).map(group => ({
    ...group,
    systemBucketId: autoAssign(group.minute, config.buckets),
    actualBucketId: config.groupOverrides[groupKey(group.station, group.minute)] || autoAssign(group.minute, config.buckets),
    manual: groupKey(group.station, group.minute) in config.groupOverrides,
    manualHubs: group.hubs.filter(h => h.id in config.hubOverrides).length,
  }));
}

function App() {
  const [activeTab, setActiveTab] = useState("spx"); // "exsd" | "spx"
  const [page, setPage] = useState({ name: "list" });
  const [expandedNodes, setExpandedNodes] = useState(() => Object.fromEntries(NODES.map(n => [n.id, true])));
  const [configs, setConfigs] = useState(makeInitialConfigs);
  const [nodeFilter, setNodeFilter] = useState("");
  const [serviceFilter, setServiceFilter] = useState("All");
  const [expandedBucket, setExpandedBucket] = useState(null);
  const [expandedStation, setExpandedStation] = useState(null);
  const [expandedCot, setExpandedCot] = useState(null);
  const [toast, setToast] = useState("");
  const [dirty, setDirty] = useState(false);

  const openRule = (nodeId, serviceLevel, mode, initialStep = 1) => {
    setPage({ name: mode, nodeId, serviceLevel, initialStep });
    setExpandedBucket(null);
    setExpandedStation(null);
    setExpandedCot(null);
    setDirty(false);
  };

  const goList = () => {
    setPage({ name: "list" });
    setExpandedBucket(null);
    setExpandedStation(null);
    setExpandedCot(null);
    setDirty(false);
  };

  const showToast = (message) => {
    setToast(message);
    window.setTimeout(() => setToast(""), 2200);
  };

  const switchTab = (tab) => {
    if (tab === activeTab) return;
    setActiveTab(tab);
    setPage({ name: "list" });
  };

  return (
    <div className="app">
      <TopNav />
      <div className="shell">
        <SideNav />
        <main className="content">
          <PageTabs activeTab={activeTab} switchTab={switchTab} />
          {page.name === "list" && activeTab === "wh-exht" ? (
            <WHExHTPage />
          ) : page.name === "list" ? (
            <RuleList
              configs={configs}
              activeTab={activeTab}
              serviceFilter={serviceFilter}
              setServiceFilter={setServiceFilter}
              openRule={openRule}
              showToast={showToast}
            />
          ) : (
            <RuleEditor
              key={`${page.name}-${page.nodeId}-${page.serviceLevel}`}
              page={page}
              config={configs[page.nodeId][page.serviceLevel]}
              setConfigs={setConfigs}
              setPage={setPage}
              goList={goList}
              dirty={dirty}
              setDirty={setDirty}
              showToast={showToast}
              expandedBucket={expandedBucket}
              setExpandedBucket={setExpandedBucket}
              expandedStation={expandedStation}
              setExpandedStation={setExpandedStation}
              expandedCot={expandedCot}
              setExpandedCot={setExpandedCot}
            />
          )}
        </main>
      </div>
      {toast && <div className="toast">{toast}</div>}
      <Styles />
    </div>
  );
}

const FOLDER_ICON = (
  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    <path d="M1.5 3.5C1.5 2.95 1.95 2.5 2.5 2.5h3.6c.28 0 .54.12.73.32l.92 1.05c.18.21.45.33.73.33h5c.55 0 1 .45 1 1v6.3c0 .55-.45 1-1 1H2.5c-.55 0-1-.45-1-1V3.5Z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round"/>
  </svg>
);

const CHEVRON_DOWN = (
  <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
    <path d="M2 3.5 5 6.5 8 3.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>
);

const CHEVRON_UP = (
  <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
    <path d="M2 6.5 5 3.5 8 6.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>
);

const CHEVRON_RIGHT = (
  <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
    <path d="M3.5 2 6.5 5 3.5 8" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>
);

const CHEVRON_RIGHT_LEFT = (
  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
    <path d="M9 3 5 7l4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>
);

const TRASH_ICON = (
  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
    <path d="M2.5 3.5h9M5 3.5V2.5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1M3.5 3.5l.6 7.4a1 1 0 0 0 1 .9h3.8a1 1 0 0 0 1-.9l.6-7.4M6 6v3.5M8 6v3.5" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>
);

const PLUS_ICON = (
  <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
    <path d="M6 2.5v7M2.5 6h7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
  </svg>
);

const PENCIL_ICON = (
  <svg width="11" height="11" viewBox="0 0 11 11" fill="none" aria-hidden="true">
    <path d="M7.5 1.5 9.5 3.5 3.5 9.5 1 10l.5-2.5 6-6Z" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>
);

const HELP_ICON = (
  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
    <circle cx="7" cy="7" r="6" stroke="currentColor" strokeWidth="1.1"/>
    <path d="M5.4 5.4c.15-.85.84-1.4 1.7-1.4 1.05 0 1.7.7 1.7 1.5 0 .65-.35.95-.95 1.25-.5.25-.85.45-.85.95v.2M7 9.7v.4" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round"/>
  </svg>
);

const PAGE_SIZE_OPTIONS = [
  { value: 10, label: "10 / page" },
  { value: 20, label: "20 / page" },
  { value: 50, label: "50 / page" },
  { value: 100, label: "100 / page" },
];

function normalizeOptions(options) {
  return options.map(option => (
    typeof option === "object" ? option : { value: option, label: option }
  ));
}

function SelectControl({ value, onChange, options, className = "", ariaLabel }) {
  const normalized = normalizeOptions(options);
  const selected = normalized.find(option => String(option.value) === String(value));
  return (
    <div className={"fp-select" + (className ? ` ${className}` : "")}>
      <span className="fp-select-value">{selected ? selected.label : String(value)}</span>
      <select aria-label={ariaLabel} value={value} onChange={e => onChange(e.target.value)}>
        {normalized.map(option => (
          <option key={String(option.value)} value={option.value}>{option.label}</option>
        ))}
      </select>
      <span className="chev">{CHEVRON_DOWN}</span>
    </div>
  );
}

function paginationItems(currentPage, totalPages) {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const anchored = [1, currentPage - 1, currentPage, currentPage + 1, totalPages]
    .filter(pageNumber => pageNumber >= 1 && pageNumber <= totalPages);
  const pages = Array.from(new Set(anchored)).sort((a, b) => a - b);
  return pages.reduce((items, pageNumber, index) => {
    if (index > 0 && pageNumber - pages[index - 1] > 1) items.push("ellipsis-" + pageNumber);
    items.push(pageNumber);
    return items;
  }, []);
}

function PaginationControl({ currentPage, totalPages, totalItems, pageStart, pageEnd, pageSize, onPageChange, onPageSizeChange }) {
  return (
    <div className="fp-pagination">
      <div className="fp-pagination-summary">
        {totalItems === 0 ? "0 items" : `${pageStart + 1}-${pageEnd} of ${totalItems} items`}
      </div>
      <button
        className="fp-page-btn fp-page-arrow"
        onClick={() => onPageChange(Math.max(1, currentPage - 1))}
        disabled={currentPage === 1}
        aria-label="Previous page"
      >
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none"><path d="M6.5 2 3.5 5l3 3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/></svg>
      </button>
      {paginationItems(currentPage, totalPages).map(item => typeof item === "string" ? (
        <span key={item} className="fp-page-ellipsis">...</span>
      ) : (
        <button
          key={item}
          className={"fp-page-btn" + (item === currentPage ? " active" : "")}
          onClick={() => onPageChange(item)}
        >
          {item}
        </button>
      ))}
      <button
        className="fp-page-btn fp-page-arrow"
        onClick={() => onPageChange(Math.min(totalPages, currentPage + 1))}
        disabled={currentPage === totalPages}
        aria-label="Next page"
      >
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none"><path d="M3.5 2 6.5 5l-3 3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/></svg>
      </button>
      <SelectControl
        className="fp-page-size"
        value={pageSize}
        onChange={value => onPageSizeChange(Number(value))}
        options={PAGE_SIZE_OPTIONS}
        ariaLabel="Rows per page"
      />
    </div>
  );
}

function TopNav() {
  const navItems = [
    { label: "OMS", icon: "folder" },
    { label: "FNS", icon: "shop", active: true },
    { label: "Fulfillment Product", icon: "folder" },
    { label: "Inventory", icon: "folder" },
    { label: "System Setting", icon: "gear" },
    { label: "User & Role", icon: "user" },
    { label: "Admin Tool", icon: "folder" },
    { label: "Basic Info", icon: "folder" },
  ];
  return (
    <div className="top-strip">
      <div className="top-strip-accent"></div>
      <div className="top-strip-inner">
        <div className="brand-block">
          <div className="shop-mark">S</div>
          <span className="brand-name">Fulfillment</span>
          <span className="chev">{CHEVRON_DOWN}</span>
        </div>
        <div className="market">
          <span>PH</span>
          <span className="chev">{CHEVRON_DOWN}</span>
        </div>
        <div className="top-links">
          {navItems.map(item => (
            <div key={item.label} className={"top-link" + (item.active ? " active" : "")}>
              <span className="top-link-icon">{item.icon === "shop" ? <span className="shop-dot">S</span> : FOLDER_ICON}</span>
              <span>{item.label}</span>
            </div>
          ))}
        </div>
        <div className="top-right">
          <span className="env-pill">LIVE</span>
          <span>GMT+8</span>
          <span className="user-pill">harbor.liu <span className="chev">{CHEVRON_DOWN}</span></span>
        </div>
      </div>
      <div className="live-banner">Live Environment</div>
    </div>
  );
}

function SideNav() {
  const nodeItems = ["Node Basic Info", "Node Availability", "Node Type & Capability", "Node Priority", "Shop Priority", "Return Node Setting", "ExSD Rule Setting", "SBS Pop-up Setting", "Park Configuration"];
  return (
    <aside className="side">
      <div className="side-group expanded">
        <div className="side-group-title">
          <span className="group-label"><span className="group-icon">{FOLDER_ICON}</span>Node Management</span>
          <span className="chev">{CHEVRON_UP}</span>
        </div>
        <div className="side-items">
          {nodeItems.map(item => <div key={item} className={"side-item" + (item === "ExSD Rule Setting" ? " active" : "")}>{item}</div>)}
        </div>
      </div>
      <div className="side-group">
        <div className="side-group-title">
          <span className="group-label"><span className="group-icon">{FOLDER_ICON}</span>Arc Management</span>
          <span className="chev">{CHEVRON_DOWN}</span>
        </div>
      </div>
      <div className="side-group">
        <div className="side-group-title">
          <span className="group-label"><span className="group-icon">{FOLDER_ICON}</span>Cluster Management</span>
          <span className="chev">{CHEVRON_DOWN}</span>
        </div>
      </div>
    </aside>
  );
}

const DRAG_ICON = (
  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
    <path d="M7 1v12M1 7h12" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"/>
    <path d="M4.5 4 7 1.5 9.5 4M4.5 10 7 12.5 9.5 10M4 4.5 1.5 7 4 9.5M10 4.5 12.5 7 10 9.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>
);

const EXHT_POOL = ["ExSD", "SPX LH Schedule", "SPX ExSD", "Standard Delivery", "Same Day Delivery", "Next Day Delivery"];
const EXHT_FIXED_LAST = "SBD";

function WHExHTPage() {
  const [items, setItems] = useState(["ExSD", "SPX LH Schedule", "SPX ExSD"]);
  const [dragIdx, setDragIdx] = useState(null);
  const [dragOverIdx, setDragOverIdx] = useState(null);
  const [addValue, setAddValue] = useState("");

  const available = EXHT_POOL.filter(p => !items.includes(p));

  const handleDragStart = (idx) => setDragIdx(idx);
  const handleDragOver = (e, idx) => { e.preventDefault(); setDragOverIdx(idx); };
  const handleDrop = (idx) => {
    if (dragIdx === null || dragIdx === idx) { setDragIdx(null); setDragOverIdx(null); return; }
    const next = items.slice();
    const [moved] = next.splice(dragIdx, 1);
    next.splice(idx, 0, moved);
    setItems(next);
    setDragIdx(null);
    setDragOverIdx(null);
  };
  const handleDragEnd = () => { setDragIdx(null); setDragOverIdx(null); };
  const addItem = (val) => {
    if (!val || items.includes(val)) return;
    setItems(prev => [...prev, val]);
    setAddValue("");
  };
  const removeItem = (item) => setItems(prev => prev.filter(i => i !== item));

  const allDisplayed = [...items, EXHT_FIXED_LAST];

  return (
    <section className="panel">
      <div className="exht-card">
        <div className="exht-card-head"><h3>Rule Info</h3></div>
        <div className="exht-card-body">
          <div className="exht-field-row">
            <label className="exht-label"><span className="req-star">*</span> Priority</label>
            <div className="exht-field-content">
              <div className="exht-tags">
                {items.map(item => (
                  <span key={item} className="exht-tag">
                    {item}
                    <span className="exht-tag-x" onClick={() => removeItem(item)}>×</span>
                  </span>
                ))}
                <span className="exht-tag exht-tag-locked">{EXHT_FIXED_LAST} <span className="exht-tag-lock">🔒</span></span>
              </div>
              <div className="exht-add-row">
                <div className="fp-select exht-add-select">
                  <span className="fp-select-value">{addValue || "Add priority…"}</span>
                  <select value={addValue} onChange={e => addItem(e.target.value)} aria-label="Add priority item">
                    <option value="">Add priority…</option>
                    {available.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                  </select>
                  <span className="chev">{CHEVRON_DOWN}</span>
                </div>
              </div>
              <div className="exht-priority-list">
                {items.map((item, idx) => (
                  <div
                    key={item}
                    className={"exht-row" + (dragOverIdx === idx && dragIdx !== idx ? " drag-over" : "") + (dragIdx === idx ? " dragging" : "")}
                    draggable
                    onDragStart={() => handleDragStart(idx)}
                    onDragOver={e => handleDragOver(e, idx)}
                    onDrop={() => handleDrop(idx)}
                    onDragEnd={handleDragEnd}
                  >
                    <span className="exht-row-num">{idx + 1}</span>
                    <span className="exht-row-name">{item}</span>
                    <button className="exht-row-del" onClick={() => removeItem(item)} aria-label={`Remove ${item}`}>×</button>
                    <span className="exht-drag-handle">{DRAG_ICON}</span>
                  </div>
                ))}
                <div className="exht-row exht-row-locked">
                  <span className="exht-row-num">{items.length + 1}</span>
                  <span className="exht-row-name">{EXHT_FIXED_LAST}</span>
                  <span className="exht-row-lock-label">Fixed — lowest priority</span>
                  <span className="exht-drag-handle exht-drag-handle-disabled">{DRAG_ICON}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function PageTabs({ activeTab, switchTab }) {
  const tabs = [
    { key: "wh-exht", label: "WH ExHT Setting" },
    { key: "exsd", label: "ExSD Rule Setting" },
    { key: "history", label: "ExSD Rule History" },
    { key: "spx", label: "SPX ExSD Rule Setting" },
    { key: "flexible", label: "Flexible SLA" },
    { key: "flexible-history", label: "Flexible SLA History" },
    { key: "linehaul", label: "SLA LineHaul Schedule" },
  ];
  return (
    <div className="page-tabs">
      {tabs.map(tab => (
        <button
          key={tab.key}
          className={tab.key === activeTab ? "active" : ""}
          onClick={() => switchTab && switchTab(tab.key)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

function RuleList({ configs, activeTab, serviceFilter, setServiceFilter, openRule, showToast }) {
  const isSpx = activeTab === "spx";
  const rows = NODES.map(node => ({
    node,
    serviceLevels: node.serviceLevels.filter(sl => serviceFilter === "All" || sl === serviceFilter),
  })).filter(r => r.serviceLevels.length > 0);

  const handleEdit = (nodeId, sl) => {
    if (isSpx) {
      openRule(nodeId, sl, "edit");
    } else {
      showToast(`Edit ExSD Rule for ${nodeId} / ${sl}`);
    }
  };
  const handleView = (nodeId, sl) => {
    if (isSpx) {
      openRule(nodeId, sl, "view");
    } else {
      showToast(`View ExSD Rule for ${nodeId} / ${sl}`);
    }
  };
  const handleAssign = (nodeId, sl) => {
    if (isSpx) {
      openRule(nodeId, sl, "edit", 2);
    } else {
      showToast(`Assign buckets for ${nodeId} / ${sl}`);
    }
  };

  return (
    <section className="panel">
      <div className="filter-bar">
        <div className="filter-group">
          <label>Service Level :</label>
          <SelectControl
            className="filter-select"
            value={serviceFilter}
            onChange={setServiceFilter}
            options={["All", ...SERVICE_LEVELS]}
            ariaLabel="Service Level"
          />
        </div>
        {isSpx && (
          <div className="filter-bar-actions">
            <button className="brand-btn" onClick={() => showToast("Mass Upload")}>Mass Upload</button>
            <button className="brand-btn" onClick={() => showToast("Export")}>Export</button>
          </div>
        )}
      </div>
      <div className="table-wrap">
        <table className="rule-table">
          <colgroup>
            <col style={{ width: "18%" }} />
            <col style={{ width: "42%" }} />
            <col style={{ width: "40%" }} />
          </colgroup>
          <thead>
            <tr>
              <th>Node ID</th>
              <th>Service Level</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, gi) =>
              row.serviceLevels.map((sl, si) => (
                <tr key={`${row.node.id}-${sl}`} className={si === row.serviceLevels.length - 1 ? "group-end" : ""}>
                  {si === 0 && (
                    <td rowSpan={row.serviceLevels.length} className="node-id-cell">
                      <span className="mono node-id-strong">{row.node.id}</span>
                    </td>
                  )}
                  <td className="sl-inline-cell"><span className={`sl-tag sl-${slug(sl)}`}>{sl}</span></td>
                  <td className="actions-cell">
                    <button className="link-btn" onClick={() => handleEdit(row.node.id, sl)}>Edit</button>
                    <button className="link-btn" onClick={() => handleView(row.node.id, sl)}>View</button>
                  </td>
                </tr>
              ))
            )}
            {rows.length === 0 && (
              <tr><td colSpan="3" className="empty">No rule matched.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function RuleEditor({
  page,
  config,
  setConfigs,
  setPage,
  goList,
  dirty,
  setDirty,
  showToast,
  expandedBucket,
  setExpandedBucket,
  expandedStation,
  setExpandedStation,
  expandedCot,
  setExpandedCot,
}) {
  const [editorStep, setEditorStep] = useState(page.initialStep || 1);
  const node = NODES.find(n => n.id === page.nodeId);
  const readonly = page.name === "view";
  const goStep1 = () => setEditorStep(1);
  const goStep2 = () => setEditorStep(2);
  const hubRows = useMemo(() => generateHubRows(page.nodeId), [page.nodeId]);
  const bucketMap = useMemo(() => Object.fromEntries(config.buckets.map(b => [b.id, b])), [config.buckets]);
  const sortedBuckets = useMemo(() => config.buckets.slice().sort((a, b) => parseTime(a.cotCutoff) - parseTime(b.cotCutoff)), [config.buckets]);
  const socSummary = useMemo(() => computeSocSummary(hubRows, config), [hubRows, config]);
  const totalAdo = socSummary.reduce((sum, soc) => sum + soc.ado, 0);

  const updateConfig = (updater) => {
    setConfigs(prev => {
      const oldConfig = prev[page.nodeId][page.serviceLevel];
      const nextConfig = updater(oldConfig);
      return { ...prev, [page.nodeId]: { ...prev[page.nodeId], [page.serviceLevel]: nextConfig } };
    });
    setDirty(true);
  };

  const updateBucket = (bucketId, patch) => updateConfig(old => ({ ...old, buckets: old.buckets.map(bucket => bucket.id === bucketId ? { ...bucket, ...patch } : bucket) }));
  const addBucket = () => updateConfig(old => ({ ...old, buckets: [...old.buckets, makeBucket(`Bucket ${old.buckets.length + 1}`, BUCKET_COLORS[old.buckets.length % BUCKET_COLORS.length], "23:59", [makeRule("00:00", "23:59", "23:59", 1)])] }));
  const deleteBucket = (bucketId) => updateConfig(old => ({
    ...old,
    buckets: old.buckets.filter(bucket => bucket.id !== bucketId),
    groupOverrides: Object.fromEntries(Object.entries(old.groupOverrides).filter(([, value]) => value !== bucketId)),
    hubOverrides: Object.fromEntries(Object.entries(old.hubOverrides).filter(([, value]) => value !== bucketId)),
  }));
  const setDefaultBucket = (bucketId) => updateConfig(old => ({ ...old, defaultBucketId: bucketId }));
  const updateRule = (bucketId, ruleId, patch) => updateConfig(old => ({ ...old, buckets: old.buckets.map(bucket => bucket.id === bucketId ? { ...bucket, rules: bucket.rules.map(rule => rule.id === ruleId ? { ...rule, ...patch } : rule) } : bucket) }));
  const addRule = (bucketId) => updateConfig(old => ({ ...old, buckets: old.buckets.map(bucket => bucket.id === bucketId ? { ...bucket, rules: [...bucket.rules, makeRule("12:00", "23:59", "23:59", 1)] } : bucket) }));
  const deleteRule = (bucketId, ruleId) => updateConfig(old => ({ ...old, buckets: old.buckets.map(bucket => bucket.id === bucketId ? { ...bucket, rules: bucket.rules.filter(rule => rule.id !== ruleId) } : bucket) }));

  const setGroupBucket = (station, minute, bucketId) => updateConfig(old => ({ ...old, groupOverrides: { ...old.groupOverrides, [groupKey(station, minute)]: bucketId } }));
  const clearGroupBucket = (station, minute) => updateConfig(old => {
    const next = { ...old.groupOverrides };
    delete next[groupKey(station, minute)];
    return { ...old, groupOverrides: next };
  });
  const setHubBucket = (hubId, bucketId) => updateConfig(old => ({ ...old, hubOverrides: { ...old.hubOverrides, [hubId]: bucketId } }));
  const clearHubBucket = (hubId) => updateConfig(old => {
    const next = { ...old.hubOverrides };
    delete next[hubId];
    return { ...old, hubOverrides: next };
  });

  const save = () => {
    setDirty(false);
    showToast(`Saved ${page.nodeId} / ${page.serviceLevel}`);
  };

  const [hubFilter, setHubFilter] = useState("");
  const [stationFilter, setStationFilter] = useState("All");
  const [cotFilter, setCotFilter] = useState("");
  const [bucketFilter, setBucketFilter] = useState("All");
  const [hubPage, setHubPage] = useState(1);
  const [hubPageSize, setHubPageSize] = useState(10);
  const filteredHubs = useMemo(() => hubRows.filter(hub => {
    if (hubFilter.trim() && !(`${hub.id} ${hub.name}`.toLowerCase().includes(hubFilter.trim().toLowerCase()))) return false;
    if (stationFilter !== "All" && hub.nextStation !== stationFilter) return false;
    if (cotFilter) {
      const filterMin = parseTime(cotFilter);
      if (Math.abs(filterMin - hub.cotMinute) > 14) return false;
    }
    if (bucketFilter !== "All") {
      const bid = config.hubOverrides[hub.id] || config.groupOverrides[groupKey(hub.nextStation, hub.cotMinute)] || autoAssign(hub.cotMinute, config.buckets);
      if (bid !== bucketFilter) return false;
    }
    return true;
  }), [hubRows, hubFilter, stationFilter, cotFilter, bucketFilter, config]);

  const totalPages = Math.max(1, Math.ceil(filteredHubs.length / hubPageSize));
  const currentPage = Math.min(hubPage, totalPages);
  const pageStart = (currentPage - 1) * hubPageSize;
  const pageEnd = Math.min(pageStart + hubPageSize, filteredHubs.length);
  const pagedHubs = filteredHubs.slice(pageStart, pageEnd);

  React.useEffect(() => { setHubPage(1); }, [hubFilter, stationFilter, cotFilter, bucketFilter, hubPageSize]);

  const massUploadInputRef = React.useRef(null);

  const triggerMassUpload = () => {
    if (massUploadInputRef.current) {
      massUploadInputRef.current.value = "";
      massUploadInputRef.current.click();
    }
  };

  const handleMassUploadFile = (file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || "");
      const bucketByName = Object.fromEntries(config.buckets.map(bucket => [bucket.name.trim().toLowerCase(), bucket.id]));
      const stationSet = new Set(NEXT_STATIONS);
      const overrides = {};
      for (const line of text.split(/\r?\n/).map(x => x.trim()).filter(Boolean)) {
        if (/^next station/i.test(line)) continue;
        const [station, cotText, bucketName] = line.split(",").map(x => x?.trim());
        if (!stationSet.has(station) || !/^\d{2}:\d{2}$/.test(cotText || "") || !((bucketName || "").toLowerCase() in bucketByName)) continue;
        const bucketId = bucketByName[bucketName.toLowerCase()];
        if (bucketId) overrides[groupKey(station, parseTime(cotText))] = bucketId;
      }
      const count = Object.keys(overrides).length;
      if (!count) {
        showToast("No valid upload rows found");
        return;
      }
      updateConfig(old => ({ ...old, groupOverrides: { ...old.groupOverrides, ...overrides } }));
      showToast(`Mass uploaded ${count} SOC + COT assignments`);
    };
    reader.readAsText(file);
  };

  const exportWithFormat = () => {
    const lines = ["LM Hub ID,LM Hub Name,WHS Next Station,ADO,Back Calculated COT,Assigned Bucket"];
    for (const hub of hubRows) {
      const bucketId = config.hubOverrides[hub.id] || config.groupOverrides[groupKey(hub.nextStation, hub.cotMinute)] || autoAssign(hub.cotMinute, config.buckets);
      const bucket = bucketMap[bucketId];
      lines.push([hub.id, hub.name, hub.nextStation, hub.ado, fmtTime(hub.cotMinute) + ":00", bucket?.name || ""].join(","));
    }
    triggerCsvDownload(lines.join("\n"), `spx-exsd-${page.nodeId}-${slug(page.serviceLevel)}-formatted.csv`);
    showToast("Exported with format");
  };

  const exportWithOriginalFile = () => {
    const lines = ["LM Hub ID,LM Hub Name,WHS Next Station,ADO,Back Calculated COT,Assigned Bucket"];
    for (const hub of hubRows) {
      const bucketId = autoAssign(hub.cotMinute, config.buckets);
      const bucket = bucketMap[bucketId];
      lines.push([hub.id, hub.name, hub.nextStation, hub.ado, fmtTime(hub.cotMinute) + ":00", bucket?.name || ""].join(","));
    }
    triggerCsvDownload(lines.join("\n"), `spx-exsd-${page.nodeId}-${slug(page.serviceLevel)}-original.csv`);
    showToast("Exported with original file");
  };

  const triggerCsvDownload = (csv, filename) => {
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const downloadTemplate = () => {
    const csv = ["Next Station,SPX COT,Assigned Bucket"].join("\n");
    triggerCsvDownload(csv, `spx-exsd-template-${page.nodeId}-${slug(page.serviceLevel)}.csv`);
    showToast("Template downloaded");
  };

  return (
    <section className="editor">
      {/* Prominent 2-step stepper */}
      <div className="editor-stepper">
        <button className="inline-back" onClick={goList} aria-label="Back to list">{CHEVRON_RIGHT_LEFT}</button>
        <div className="stepper-steps">
          <div className={"stepper-step" + (editorStep === 1 ? " active" : " done")} onClick={goStep1}>
            <span className="step-circle">{editorStep > 1 ? "✓" : "1"}</span>
            <div className="step-text">
              <span className="step-label">Step 1 of 2</span>
              <span className="step-name">Bucket Definition</span>
            </div>
          </div>
          <div className="stepper-connector"><svg width="32" height="2"><line x1="0" y1="1" x2="32" y2="1" stroke="#d8dde6" strokeWidth="1.5" strokeDasharray="4 3"/></svg></div>
          <div className={"stepper-step" + (editorStep === 2 ? " active" : "")} onClick={editorStep > 1 ? goStep2 : undefined}>
            <span className="step-circle">2</span>
            <div className="step-text">
              <span className="step-label">Step 2 of 2</span>
              <span className="step-name">Bucket Assignment</span>
            </div>
          </div>
        </div>
        <div className="stepper-meta">
          <span>Region: <b>{node.region}</b></span>
          <span>Node ID: <b className="mono">{page.nodeId}</b></span>
          <span>Service Level: <b>{page.serviceLevel}</b></span>
        </div>
      </div>

      {/* Step 1: Bucket Definition */}
      {editorStep === 1 && <div className="editor-grid">
        <div className="section-head">
          <div className="section-title-row">
            <span className="section-num-badge">1</span>
            <h3>Bucket Definition</h3>
          </div>
        </div>
        <div className="bucket-flat-table bucket-scroll-area">
          <table className="bucket-table-grid">
            <colgroup>
              <col style={{ width: "72px" }} />
              <col style={{ width: "220px" }} />
              <col style={{ width: "auto" }} />
              <col style={{ width: "auto" }} />
              <col style={{ width: "80px" }} />
              <col style={{ width: "110px" }} />
              <col style={{ width: "110px" }} />
            </colgroup>
            <thead>
              <tr>
                <th>Bucket ID</th>
                <th>Bucket</th>
                <th><span className="th-with-help">Order Creation Time Interval (GMT+8)<span className="help-mark">{HELP_ICON}</span></span></th>
                <th>SLA Deadline (GMT+8)</th>
                <th>Delete Time</th>
                <th>Default Bucket</th>
                <th>Delete Bucket</th>
              </tr>
            </thead>
            <tbody>
              {sortedBuckets.map((bucket, bIdx) => {
                const sortedRules = bucket.rules.slice().sort((a, b) => parseTime(a.start) - parseTime(b.start));
                const rowSpan = sortedRules.length + (readonly ? 0 : 1);
                return (
                  <React.Fragment key={bucket.id}>
                    {sortedRules.map((rule, rIdx) => (
                      <tr key={rule.id} className={"bucket-flat-row" + (rIdx === 0 ? " first-of-bucket" : "")}>
                        {rIdx === 0 && (
                          <>
                            <td rowSpan={rowSpan} className="bucket-id-td mono">{bIdx + 1}</td>
                            <td rowSpan={rowSpan} className="bucket-name-td">
                              <div className="bucket-name-cell">
                                <span className="dot" style={{ background: bucket.color }}></span>
                                {readonly
                                  ? <span>{bucket.name}</span>
                                  : (
                                    <div className="bucket-name-edit-wrap">
                                      <input value={bucket.name} onChange={e => updateBucket(bucket.id, { name: e.target.value })} />
                                      <span className="edit-pencil">{PENCIL_ICON}</span>
                                    </div>
                                  )}
                              </div>
                            </td>
                          </>
                        )}
                        <td className="interval-td">
                          {readonly ? (
                            <span className="mono">{timeWithSec(rule.start)} - {timeWithSec(rule.end)}</span>
                          ) : (
                            <div className="interval-inputs">
                              <input type="time" step="1" value={rule.start} onChange={e => updateRule(bucket.id, rule.id, { start: e.target.value })} />
                              <span className="dash">-</span>
                              <input type="time" step="1" value={rule.end} onChange={e => updateRule(bucket.id, rule.id, { end: e.target.value })} />
                            </div>
                          )}
                        </td>
                        <td className="sla-td">
                          {readonly ? (
                            <span className="mono">{timeWithSec(rule.slaTime)}{rule.slaAddDays ? ` + ${rule.slaAddDays}(d)` : " + 0(d)"}</span>
                          ) : (
                            <div className="sla-inputs">
                              <input type="time" step="1" value={rule.slaTime} onChange={e => updateRule(bucket.id, rule.id, { slaTime: e.target.value })} />
                              <span className="plus">+</span>
                              <input className="day-input" type="number" min="0" max="14" value={rule.slaAddDays} onChange={e => updateRule(bucket.id, rule.id, { slaAddDays: Number(e.target.value) || 0 })} />
                              <span className="unit">(d)</span>
                            </div>
                          )}
                        </td>
                        <td className="del-time-td">
                          {!readonly && (
                            <button
                              className="icon-btn"
                              onClick={() => deleteRule(bucket.id, rule.id)}
                              disabled={bucket.rules.length === 1}
                              aria-label="Delete time"
                            >
                              {TRASH_ICON}
                            </button>
                          )}
                        </td>
                        {rIdx === 0 && (
                          <>
                            <td rowSpan={rowSpan} className="default-bucket-td">
                              <label className="radio-wrap" title="Set as default bucket">
                                <input
                                  type="radio"
                                  name={`default-bucket-${page.nodeId}-${page.serviceLevel}`}
                                  checked={config.defaultBucketId === bucket.id}
                                  onChange={() => setDefaultBucket(bucket.id)}
                                  disabled={readonly}
                                />
                                <span className="radio-dot"></span>
                              </label>
                            </td>
                            <td rowSpan={rowSpan} className="del-bucket-td">
                              {!readonly && (
                                <button
                                  className="del-link"
                                  onClick={() => deleteBucket(bucket.id)}
                                  disabled={config.buckets.length === 1}
                                >
                                  Delete
                                </button>
                              )}
                            </td>
                          </>
                        )}
                      </tr>
                    ))}
                    {!readonly && (
                      <tr className="add-time-row">
                        <td colSpan={4}>
                          <button className="add-time-btn" onClick={() => addRule(bucket.id)}>
                            <span className="plus-icon">{PLUS_ICON}</span>
                            Add Time
                          </button>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
              {!readonly && (
                <tr className="add-bucket-row">
                  <td colSpan={7}>
                    <button className="add-bucket-btn" onClick={addBucket}>
                      <span className="plus-icon">{PLUS_ICON}</span>
                      Add Bucket
                    </button>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>}

      {editorStep === 1 && <div className="step-footer-actions">
        <button className="primary" onClick={goStep2}>Next: Bucket Assignment →</button>
        <button className="plain" onClick={goList}>Cancel</button>
      </div>}

      {/* Step 2: Bucket Assignment */}
      {editorStep === 2 && <div className="editor-grid">
        <div className="section-head">
          <div className="section-title-row">
            <span className="section-num-badge">2</span>
            <h3>Bucket Assignment</h3>
          </div>
          <div className="section-actions">
            {!readonly && <button className="line-btn" onClick={triggerMassUpload}>Mass Upload</button>}
            {!readonly && <button className="line-btn" onClick={exportWithFormat}>Export</button>}
          </div>
        </div>
        <div className="hub-search-bar">
          <div className="filter-group">
            <label>LM Hub :</label>
            <input value={hubFilter} onChange={e => setHubFilter(e.target.value)} placeholder="Search ID or name" />
          </div>
          <div className="filter-group">
            <label>WHS Next Station :</label>
            <SelectControl
              className="filter-select"
              value={stationFilter}
              onChange={setStationFilter}
              options={["All", ...NEXT_STATIONS]}
              ariaLabel="WHS Next Station"
            />
          </div>
          <div className="filter-group">
            <label>Back Calculated COT :</label>
            <input type="time" value={cotFilter} onChange={e => setCotFilter(e.target.value)} />
          </div>
          <div className="filter-group">
            <label>Assigned Bucket :</label>
            <SelectControl
              className="filter-select"
              value={bucketFilter}
              onChange={setBucketFilter}
              options={[{ value: "All", label: "All" }, ...sortedBuckets.map(bucket => ({ value: bucket.id, label: bucket.name }))]}
              ariaLabel="Assigned Bucket"
            />
          </div>
          <div className="filter-spacer">
            <button className="primary search-btn">Search</button>
            <button className="plain" onClick={() => { setHubFilter(""); setStationFilter("All"); setCotFilter(""); setBucketFilter("All"); }}>Reset</button>
          </div>
        </div>
        <div className="hub-flat-table hub-scroll-area">
          <table className="hub-table-grid">
            <colgroup>
              <col style={{ width: "260px" }} />
              <col style={{ width: "220px" }} />
              <col style={{ width: "120px" }} />
              <col style={{ width: "180px" }} />
              <col style={{ width: "auto" }} />
            </colgroup>
            <thead>
              <tr>
                <th>LM Hub</th>
                <th>WHS Next Station</th>
                <th>ADO</th>
                <th>Back Calculated COT</th>
                <th>Assigned Bucket</th>
              </tr>
            </thead>
            <tbody>
              {pagedHubs.map(hub => {
                const assignedBucketId = config.hubOverrides[hub.id] || config.groupOverrides[groupKey(hub.nextStation, hub.cotMinute)] || autoAssign(hub.cotMinute, config.buckets);
                const assignedBucket = bucketMap[assignedBucketId];
                const manual = hub.id in config.hubOverrides;
                return (
                  <tr key={hub.id} className="hub-flat-row">
                    <td className="hub-cell">
                      <div className="hub-id-line"><span className="mono">{hub.id}</span></div>
                      <div className="hub-name-line">{hub.name}</div>
                    </td>
                    <td>{hub.nextStation}</td>
                    <td className="mono">{fmtFull(hub.ado)}</td>
                    <td className="mono">{fmtTime(hub.cotMinute)}:00</td>
                    <td className="assigned-bucket-cell">
                      {readonly ? (
                        <div className="bucket-name-cell" style={{ paddingTop: 0 }}>
                          <span className="dot" style={{ background: assignedBucket?.color || "#ccc" }}></span>
                          <span>{assignedBucket?.name || "-"}</span>
                        </div>
                      ) : (
                        <div className="assigned-bucket-edit">
                          <span className="dot bucket-dot-preview" style={{ background: assignedBucket?.color || "#ccc" }}></span>
                          <SelectControl
                            className="table-select"
                            value={assignedBucketId}
                            onChange={value => setHubBucket(hub.id, value)}
                            options={sortedBuckets.map(bucket => ({ value: bucket.id, label: bucket.name }))}
                            ariaLabel={`Assigned bucket for ${hub.id}`}
                          />
                          {manual && <span className="manual">Manual</span>}
                          {manual && <button className="auto-link" onClick={() => clearHubBucket(hub.id)}>Reset</button>}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
              {pagedHubs.length === 0 && (
                <tr><td colSpan={5} className="empty">No LM hubs matched.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <PaginationControl
          currentPage={currentPage}
          totalPages={totalPages}
          totalItems={filteredHubs.length}
          pageStart={pageStart}
          pageEnd={pageEnd}
          pageSize={hubPageSize}
          onPageChange={setHubPage}
          onPageSizeChange={setHubPageSize}
        />
      </div>}

      {editorStep === 2 && <div className="step-footer-actions">
        <button className="plain step-back-btn" onClick={goStep1}>← Back to Bucket Definition</button>
        {readonly ? (
          <button className="primary" onClick={() => setPage({ ...page, name: "edit" })}>Edit</button>
        ) : (
          <button className="primary" onClick={save} disabled={!dirty}>Save</button>
        )}
        <button className="plain" onClick={goList}>Cancel</button>
      </div>}

      <input ref={massUploadInputRef} type="file" accept=".csv,text/csv" style={{ display: "none" }} onChange={e => handleMassUploadFile(e.target.files && e.target.files[0])} />
    </section>
  );
}

function Styles() {
  return (
    <style>{`
      .app{min-height:100vh}

      /* Top nav */
      .top-strip{position:sticky;top:0;z-index:40;background:var(--nav);color:#fff}
      .top-strip-accent{height:3px;background:linear-gradient(90deg,#ff4f4f 0%,#ff7d3d 50%,#ffb84d 100%)}
      .top-strip-inner{height:46px;display:flex;align-items:center;padding:0 16px;gap:18px;position:relative}
      .brand-block{display:flex;align-items:center;gap:8px;font-size:14px;font-weight:500}
      .shop-mark{width:22px;height:22px;border-radius:3px;background:linear-gradient(135deg,#ff7d3d,#ee4d2d);color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:13px}
      .brand-name{font-weight:500}
      .chev{display:inline-flex;align-items:center;color:#8c95a3;line-height:0}
      .market{display:flex;align-items:center;gap:6px;padding:0 14px 0 6px;border-right:1px solid rgba(255,255,255,.1);font-size:14px;color:#cfd6e2}
      .top-links{display:flex;align-self:stretch;align-items:stretch}
      .top-link{display:inline-flex;align-items:center;gap:6px;padding:0 14px;color:#cfd6e2;white-space:nowrap;font-size:13px;border-bottom:2px solid transparent}
      .top-link-icon{display:inline-flex;align-items:center;color:#a8b0bb}
      .top-link.active{color:#fff;background:var(--nav-2)}
      .top-link.active .top-link-icon{color:#fff}
      .top-link .shop-dot{width:16px;height:16px;border-radius:3px;background:linear-gradient(135deg,#ff7d3d,#ee4d2d);color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:11px}
      .top-right{margin-left:auto;display:flex;align-items:center;gap:14px;color:#cfd6e2;font-size:13px;white-space:nowrap}
      .env-pill{background:#0a0a0a;border:1px solid #2a2f37;border-radius:3px;padding:3px 8px;font-size:11px;font-weight:600;color:#fff;letter-spacing:.4px}
      .user-pill{display:inline-flex;align-items:center;gap:4px}
      .live-banner{position:absolute;left:50%;top:100%;transform:translateX(-50%);background:var(--live);color:#fff;font-size:12px;font-weight:500;padding:3px 16px 5px;border-radius:0 0 3px 3px;z-index:2;pointer-events:none}

      /* Shell */
      .shell{display:grid;grid-template-columns:212px 1fr;min-height:calc(100vh - 49px)}
      .side{background:var(--side);color:var(--side-text);padding:8px 0;position:sticky;top:49px;height:calc(100vh - 49px);overflow:auto}
      .side-group{padding:0}
      .side-group-title{display:flex;align-items:center;justify-content:space-between;padding:0 16px;height:40px;color:#fff;font-size:13px;font-weight:500;background:var(--side-2)}
      .side-group + .side-group .side-group-title{background:transparent;color:#cfd6e2;font-weight:400}
      .group-label{display:inline-flex;align-items:center;gap:8px}
      .group-icon{display:inline-flex;color:#cfd6e2}
      .side-items{padding:4px 0 8px}
      .side-item{height:30px;display:flex;align-items:center;padding-left:40px;color:var(--side-text);font-size:13px;cursor:default}
      .side-item:hover{color:#fff}
      .side-item.active{color:#fff;font-weight:600;background:rgba(255,255,255,.04)}

      .content{min-width:0;background:var(--bg);padding-bottom:80px;position:relative}
      .content::before{
        content:"";position:absolute;inset:0;pointer-events:none;z-index:0;opacity:.55;
        background-image:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='380' height='160' viewBox='0 0 380 160'><g transform='rotate(-22 190 80)' fill='rgba(120,120,120,0.08)' font-family='Helvetica,Arial,sans-serif' font-size='12'><text x='30' y='40'>harbor.liu@shopee.com</text><text x='40' y='60'>2026-05-15 09:46:26</text></g></svg>");
        background-repeat:repeat;background-size:380px 160px;
      }
      .content > *{position:relative;z-index:1}

      /* Page tabs */
      .page-tabs{height:48px;background:#fff;border-bottom:1px solid var(--line);display:flex;align-items:stretch;padding:0 20px;overflow-x:auto}
      .page-tabs button{height:48px;padding:0 20px;border:0;background:transparent;color:#4e5969;font-size:13px;cursor:default;border-bottom:2px solid transparent;white-space:nowrap}
      .page-tabs button.active{color:var(--brand);border-bottom-color:var(--brand);font-weight:500}

      /* Filter bar */
      .panel{padding:16px 20px}
      .filter-bar{min-height:56px;background:#fff;border:1px solid var(--line);border-radius:3px;display:flex;align-items:center;gap:18px;padding:12px 24px;margin-bottom:12px}
      .filter-group{display:flex;align-items:center;gap:8px;font-size:13px}
      .filter-group label{color:var(--text)}
      .fp-select{display:inline-flex;align-items:center;gap:6px;height:30px;border:1px solid #d8dde6;border-radius:3px;padding:0 8px 0 10px;background:#fff;color:var(--text);min-width:120px;position:relative;vertical-align:middle}
      .fp-select:hover{border-color:#b8c0cc}
      .fp-select:focus-within{border-color:var(--brand);box-shadow:0 0 0 2px rgba(238,77,45,.08)}
      .fp-select.disabled{background:#f7f8fa;color:#86909c;border-color:#e6e8ec}
      .fp-select select{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
      .fp-select-value{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .filter-select{min-width:148px}
      .primary{height:30px;min-width:64px;border:0;border-radius:3px;background:var(--brand);color:#fff;font-size:13px;cursor:default;padding:0 14px;font-weight:500}
      .primary:hover:not(:disabled){background:var(--brand-hover)}
      .primary:disabled{opacity:.45}
      .plain{height:30px;border:1px solid #d8dde6;border-radius:3px;background:#fff;color:var(--text);font-size:13px;padding:0 14px}

      /* Rule table */
      .table-wrap{background:#fff;border:1px solid var(--line);border-radius:3px;overflow:hidden}
      .rule-table{width:100%;border-collapse:collapse;font-size:13px}
      .rule-table thead th{background:var(--head);color:var(--text);font-weight:500;text-align:left;padding:14px 16px;border-bottom:1px solid var(--line);white-space:nowrap;font-size:13px}
      .th-with-help{display:inline-flex;align-items:center;gap:4px}
      .help-mark{color:var(--text-3);display:inline-flex;align-items:center}
      .rule-table tbody td{padding:14px 16px;vertical-align:middle;border-bottom:1px solid var(--line-2);background:#fff}
      .rule-table tbody tr.group-end td{border-bottom:1px solid var(--line)}
      .sl-cell{font-weight:500;vertical-align:middle;border-right:1px solid var(--line-2);background:#fff;text-align:left}
      .node-id-cell{font-weight:500;vertical-align:middle;border-right:1px solid var(--line-2);background:#fff;display:table-cell}
      .node-id-cell .node-id-strong{font-size:13px;font-weight:600;color:var(--text);display:block;line-height:1.4}
      .node-id-cell .node-id-sub{font-size:12px;color:var(--text-3);display:block;margin-top:2px}
      .sl-inline-cell{vertical-align:middle}
      .sl-tag{display:inline-flex;align-items:center;height:22px;border-radius:3px;padding:0 8px;font-size:12px;font-weight:500}
      .sl-standard{background:#eaf3ff;color:#1664ff}
      .sl-same-day-delivery{background:#fff4e6;color:#d97a00}
      .node-cell{color:var(--text)}
      .rule-type-cell{color:var(--text)}
      .intervals-cell{color:var(--text)}
      .iv-line{padding:3px 0;line-height:1.5}
      .iv-line + .iv-line{border-top:1px dashed var(--line-2);margin-top:2px;padding-top:5px}
      .mpt-cell{color:var(--text-3)}
      .actions-cell{white-space:nowrap}
      .link-btn{border:0;background:transparent;color:var(--link);font-size:13px;cursor:default;padding:0 4px}
      .link-btn:hover{color:var(--link-hover)}
      .link-btn + .link-btn{margin-left:8px}
      .action-sep{color:var(--line);margin:0 6px;user-select:none}
      .assign-btn{color:var(--text-2)}
      .assign-btn:hover{color:var(--text)}
      .empty{padding:48px;text-align:center;color:var(--text-3)}

      /* Editor */
      .editor{padding:16px 20px 40px}
      .editor-topbar{height:48px;background:#fff;border:1px solid var(--line);border-radius:3px;margin-bottom:12px;display:flex;align-items:center;gap:14px;padding:0 18px}
      .editor-topbar-meta{display:flex;gap:18px;color:var(--text-2);font-size:12px;flex:1;flex-wrap:wrap}
      .editor-topbar-meta b{color:var(--text);font-weight:600}
      .editor-topbar-actions{display:flex;align-items:center;gap:8px;margin-left:auto}
      .section-num-badge{width:20px;height:20px;border-radius:50%;background:var(--brand);color:#fff;font-size:11px;font-weight:700;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0}

      .editor-grid{background:#fff;border:1px solid var(--line);border-radius:3px;margin-bottom:12px;overflow:hidden}
      .section-head{min-height:48px;display:flex;align-items:center;justify-content:space-between;padding:10px 18px;border-bottom:1px solid var(--line);gap:14px}
      .section-head h3{margin:0;font-size:14px;font-weight:600}
      .section-title-row{display:flex;align-items:center;gap:14px;min-width:0;flex:1}
      .section-meta{display:flex;gap:14px;color:var(--text-2);font-size:12px;flex-wrap:wrap;margin-left:6px}
      .section-meta b{color:var(--text);font-weight:600}
      .inline-back{height:28px;width:28px;border:1px solid #d8dde6;border-radius:3px;background:#fff;color:var(--text-2);display:inline-flex;align-items:center;justify-content:center;cursor:default;flex-shrink:0}
      .inline-back:hover{color:var(--text);border-color:#b8c0cc}
      .section-sub{font-size:12px;color:var(--text-3);margin-top:3px}
      .section-actions{display:flex;align-items:center;gap:10px}
      .line-btn{height:28px;border:1px solid var(--brand);background:#fff;color:var(--brand);border-radius:3px;padding:0 12px;font-size:13px;cursor:default;white-space:nowrap}
      .mini-stat{color:var(--text-3);white-space:nowrap;font-size:12px}

      /* Shared table inputs */
      .dot{width:8px;height:8px;border-radius:50%;flex-shrink:0}
      .time-input,.interval-inputs input,.sla-inputs input{height:28px;border:1px solid #d8dde6;border-radius:3px;padding:0 8px;background:#fff;color:var(--text);font-size:13px}
      .interval-inputs,.sla-inputs{display:flex;align-items:center;gap:6px}
      .day-input{width:54px}

      /* Hub search bar (step 2) — grid for clean alignment */
      .hub-search-bar{display:grid;grid-template-columns:repeat(4, minmax(220px, 1fr)) auto;align-items:center;gap:12px 18px;padding:14px 18px;border-bottom:1px solid var(--line);background:#fafafb}
      .hub-search-bar .filter-group{display:flex;align-items:center;gap:8px;min-width:0}
      .hub-search-bar .filter-group label{color:var(--text);white-space:nowrap;font-size:13px;flex-shrink:0}
      .hub-search-bar .filter-group > input,
      .hub-search-bar .filter-group > .fp-select{flex:1;min-width:0}
      .hub-search-bar input[type="text"],.hub-search-bar input:not([type]),.hub-search-bar input[type="time"]{height:30px;border:1px solid #d8dde6;border-radius:3px;padding:0 10px;background:#fff;color:var(--text);font-size:13px}
      .hub-search-bar .fp-select{height:30px}
      .filter-spacer{display:flex;align-items:center;gap:8px;justify-self:end}
      .search-btn{height:30px;min-width:72px;padding:0 14px}
      .filter-spacer .plain{height:30px;padding:0 14px}
      .hub-flat-table{padding:0;background:#fff;overflow:auto}
      .bucket-scroll-area{max-height:300px;overflow-y:auto}
      .hub-scroll-area{max-height:420px;overflow-y:auto}
      .hub-table-grid{width:100%;border-collapse:collapse;font-size:13px}
      .hub-table-grid thead th{background:var(--head);color:var(--text);font-weight:500;text-align:left;padding:10px 14px;border-bottom:1px solid var(--line);white-space:nowrap;font-size:13px}
      .hub-table-grid tbody td{padding:10px 14px;vertical-align:middle;border-bottom:1px solid var(--line-2);background:#fff;font-size:13px}
      .hub-cell{line-height:1.4}
      .hub-id-line{font-weight:500;color:var(--text)}
      .hub-name-line{color:var(--text-3);font-size:12px;margin-top:2px}
      .assigned-bucket-cell{min-width:240px}
      .assigned-bucket-edit{display:flex;align-items:center;gap:8px;min-width:0}
      .table-select{height:28px;min-width:200px;max-width:240px}
      .auto-link{border:0;background:transparent;color:var(--link);font-size:12px;cursor:default;padding:0}
      .auto-link:hover{color:var(--link-hover)}
      .fp-pagination{min-height:40px;background:#fff;border-top:1px solid var(--line);display:flex;align-items:center;gap:4px;padding:6px 0 8px 0;font-size:13px}
      .fp-pagination-summary{color:var(--text);margin-right:3px;white-space:nowrap}
      .fp-page-btn{width:28px;height:28px;border:1px solid #d8dde6;border-radius:3px;background:#fff;color:var(--text);display:inline-flex;align-items:center;justify-content:center;padding:0;font-size:13px;line-height:1;cursor:default}
      .fp-page-btn.active{border-color:#1f2329;color:#1f2329;background:#fff;font-weight:500}
      .fp-page-btn:hover:not(:disabled){border-color:#b8c0cc;color:var(--text)}
      .fp-page-btn:disabled{background:#f7f8fa;color:#c1c7d0;border-color:#e6e8ec}
      .fp-page-arrow svg{display:block}
      .fp-page-ellipsis{height:28px;min-width:20px;display:inline-flex;align-items:center;justify-content:center;color:var(--text-3);padding:0 2px}
      .fp-page-size{height:28px;min-width:118px;margin-left:4px}

      .manual{height:20px;border-radius:3px;background:#eef2ff;color:#3f46a8;font-size:11px;padding:2px 6px}

      /* Sticky footer */
      .sticky-actions{position:sticky;bottom:0;z-index:25;background:#fff;border:1px solid var(--line);border-radius:3px;height:52px;padding:0 16px;display:flex;align-items:center;justify-content:space-between;color:var(--text-2);font-size:13px;box-shadow:0 -4px 12px rgba(15,16,18,.06)}
      .sticky-buttons{display:flex;gap:8px}
      .toast{position:fixed;top:78px;left:50%;transform:translateX(-50%);background:#1f2329;color:#fff;border-radius:3px;padding:8px 16px;z-index:100;font-size:13px}

      /* Bucket flat table (Step 1) */
      .bucket-flat-table{overflow-x:auto;background:#fff}
      .bucket-table-grid{width:100%;border-collapse:collapse;font-size:13px}
      .bucket-table-grid thead th{background:var(--head);color:var(--text);font-weight:500;text-align:left;padding:10px 14px;border-bottom:1px solid var(--line);white-space:nowrap;font-size:13px}
      .bucket-table-grid thead th:first-child{padding-left:18px}
      .bucket-table-grid tbody td{padding:10px 14px;vertical-align:top;border-bottom:1px solid var(--line-2);background:#fff;font-size:13px}
      .bucket-flat-row.first-of-bucket > td{border-top:1px solid var(--line)}
      .bucket-id-td{color:var(--text);font-weight:500;padding-left:18px!important;width:72px;vertical-align:top;padding-top:12px!important}
      .bucket-name-td{width:200px;padding-top:10px!important;vertical-align:top}
      .bucket-name-cell{display:flex;align-items:flex-start;gap:7px;padding-top:2px}
      .bucket-name-cell .dot{flex-shrink:0;margin-top:5px}
      .bucket-name-edit-wrap{display:flex;align-items:center;gap:5px;flex:1;min-width:0}
      .bucket-name-edit-wrap input{flex:1;height:28px;border:1px solid #d8dde6;border-radius:3px;padding:0 8px;color:var(--text);font-size:13px;background:#fff;min-width:100px;outline:0}
      .bucket-name-edit-wrap input:focus{border-color:var(--brand);box-shadow:0 0 0 2px rgba(238,77,45,.08)}
      .edit-pencil{color:var(--text-3);display:inline-flex;flex-shrink:0;align-items:center}
      .bucket-name-cell > span{line-height:28px;white-space:nowrap}
      .interval-td,.sla-td{white-space:nowrap;vertical-align:top;padding-top:10px!important}
      .del-time-td,.default-bucket-td,.del-bucket-td{text-align:center;vertical-align:top;padding-top:10px!important}
      .add-time-row > td,.add-bucket-row > td{background:#fff;border-bottom:1px solid var(--line-2);padding:7px 18px}

      /* Icon / delete buttons */
      .icon-btn{width:26px;height:26px;border:0;background:transparent;color:var(--text-3);cursor:default;display:inline-flex;align-items:center;justify-content:center;border-radius:3px;padding:0}
      .icon-btn:hover:not(:disabled){background:#fff0ef;color:var(--danger)}
      .icon-btn:disabled{opacity:.32;cursor:default}
      .del-link{border:0;background:transparent;color:var(--danger);font-size:13px;cursor:default;padding:0 2px;white-space:nowrap}
      .del-link:disabled{color:#c1c7d0;cursor:default}

      /* Custom radio button */
      .radio-wrap{display:inline-flex;align-items:center;cursor:default;position:relative;padding:4px}
      .radio-wrap input[type=radio]{position:absolute;opacity:0;width:0;height:0;margin:0}
      .radio-dot{width:16px;height:16px;border:1.5px solid #d8dde6;border-radius:50%;display:inline-block;position:relative;transition:border-color .15s}
      .radio-wrap:has(input:checked) .radio-dot{border-color:var(--brand)}
      .radio-wrap:has(input:checked) .radio-dot::after{content:"";position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);width:8px;height:8px;border-radius:50%;background:var(--brand)}

      /* Add time / bucket buttons */
      .add-time-btn{height:28px;border:1px dashed #d8dde6;border-radius:3px;background:transparent;color:var(--link);font-size:13px;cursor:default;display:inline-flex;align-items:center;gap:5px;padding:0 12px}
      .add-time-btn:hover{border-color:var(--brand);color:var(--brand)}
      .add-bucket-btn{height:28px;border:1px solid #d8dde6;border-radius:3px;background:#fff;color:var(--text-2);font-size:13px;cursor:default;display:inline-flex;align-items:center;gap:5px;padding:0 14px}
      .add-bucket-btn:hover{border-color:var(--brand);color:var(--brand);background:var(--brand-soft)}
      .plus-icon{display:inline-flex;align-items:center;flex-shrink:0}

      /* Filter bar actions (Export / Mass Upload) */
      .filter-bar{justify-content:flex-start}
      .filter-bar-actions{margin-left:auto;display:flex;gap:8px}
      .brand-btn{height:30px;border:1px solid var(--brand);border-radius:3px;background:var(--brand);color:#fff;font-size:13px;padding:0 14px;cursor:default;font-weight:500}
      .brand-btn:hover{background:var(--brand-hover)}

      /* 2-step stepper */
      .editor-stepper{background:#fff;border:1px solid var(--line);border-radius:3px;margin-bottom:12px;display:flex;align-items:center;padding:0 18px;gap:16px;min-height:64px}
      .stepper-steps{display:flex;align-items:center;gap:10px}
      .stepper-step{display:flex;align-items:center;gap:10px;cursor:default;padding:6px 10px;border-radius:4px}
      .stepper-step.active .step-circle{background:var(--brand);color:#fff}
      .stepper-step.active .step-name{color:var(--brand);font-weight:600}
      .stepper-step.done .step-circle{background:var(--green);color:#fff}
      .stepper-step.done .step-name{color:var(--text-2)}
      .stepper-step:not(.active):not(.done) .step-circle{background:#e6e8ec;color:var(--text-3)}
      .stepper-step:not(.active):not(.done) .step-name{color:var(--text-3)}
      .step-circle{width:28px;height:28px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-size:13px;font-weight:700;flex-shrink:0}
      .step-text{display:flex;flex-direction:column;gap:1px}
      .step-label{font-size:11px;color:var(--text-3);line-height:1.3}
      .stepper-step.active .step-label{color:var(--brand)}
      .stepper-step.done .step-label{color:var(--green)}
      .step-name{font-size:13px;color:var(--text);line-height:1.3}
      .stepper-connector{display:flex;align-items:center;padding:0 4px}
      .stepper-meta{margin-left:auto;display:flex;gap:16px;font-size:12px;color:var(--text-2)}
      .stepper-meta b{color:var(--text);font-weight:600}
      .step-footer-actions{background:#fff;border:1px solid var(--line);border-radius:3px;padding:12px 20px;display:flex;align-items:center;gap:10px;margin-top:0}
      .step-back-btn{color:var(--text-2)}

      /* Bucket dot in assignment table */
      .bucket-dot-preview{flex-shrink:0;align-self:center}

      /* WH ExHT Setting tab */
      .exht-card{background:#fff;border:1px solid var(--line);border-radius:3px;overflow:hidden}
      .exht-card-head{padding:14px 18px;border-bottom:1px solid var(--line)}
      .exht-card-head h3{margin:0;font-size:14px;font-weight:600;color:var(--text)}
      .exht-card-body{padding:20px 24px}
      .exht-field-row{display:flex;align-items:flex-start;gap:20px}
      .exht-label{width:90px;flex-shrink:0;font-size:13px;color:var(--text);padding-top:6px;text-align:right}
      .req-star{color:var(--danger);margin-right:3px}
      .exht-field-content{flex:1;max-width:560px}
      .exht-tags{display:flex;flex-wrap:wrap;gap:6px;padding:6px 10px;border:1px solid #d8dde6;border-radius:3px;background:#fff;min-height:36px;margin-bottom:8px;align-items:center}
      .exht-tag{display:inline-flex;align-items:center;gap:5px;height:22px;background:#f2f3f5;border:1px solid #e6e8ec;border-radius:3px;padding:0 8px;font-size:12px;color:var(--text)}
      .exht-tag-x{color:var(--text-3);cursor:default;font-size:14px;line-height:1}
      .exht-tag-locked{background:#fff4e6;border-color:#ffd591;color:#d97a00}
      .exht-tag-lock{font-size:11px}
      .exht-add-row{margin-bottom:10px}
      .exht-add-select{min-width:200px}
      .exht-priority-list{border:1px solid var(--line);border-radius:3px;overflow:hidden}
      .exht-row{display:flex;align-items:center;height:46px;border-bottom:1px solid var(--line-2);background:#fff;cursor:grab;user-select:none;transition:background .1s}
      .exht-row:last-child{border-bottom:none}
      .exht-row:hover:not(.exht-row-locked){background:#fafafb}
      .exht-row.drag-over{background:var(--brand-soft)}
      .exht-row.dragging{opacity:.45}
      .exht-row-locked{cursor:default;background:#fafafa}
      .exht-row-num{width:52px;text-align:center;font-size:13px;color:var(--text-3);flex-shrink:0;border-right:1px solid var(--line-2);align-self:stretch;display:flex;align-items:center;justify-content:center}
      .exht-row-name{flex:1;padding:0 16px;font-size:13px;color:var(--text)}
      .exht-row-locked .exht-row-name{color:var(--text-2)}
      .exht-row-lock-label{font-size:11px;color:var(--text-3);padding:0 10px;white-space:nowrap;border-left:1px solid var(--line-2);align-self:stretch;display:flex;align-items:center}
      .exht-row-del{border:0;background:transparent;color:var(--text-3);font-size:16px;padding:0 8px;cursor:default;line-height:1;align-self:stretch;display:flex;align-items:center}
      .exht-row-del:hover{color:var(--danger)}
      .exht-drag-handle{width:46px;display:flex;align-items:center;justify-content:center;color:var(--text-3);flex-shrink:0;border-left:1px solid var(--line-2);align-self:stretch}
      .exht-drag-handle-disabled{opacity:.25;cursor:not-allowed}

      /* Remove obsolete action-sep / assign-btn */
      .action-sep{display:none}
      .assign-btn{display:none}
    `}</style>
  );
}

ReactDOM.createRoot(document.getElementById("root")).render(<App />);
