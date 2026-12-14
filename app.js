const $ = id => document.getElementById(id);
const fields = ["amount", "nav", "fee", "distribution"];
const outputs = ["netMonthly", "units", "gross", "tax", "net", "grossYear", "netYear"];
const accountButtons = document.querySelectorAll("[data-account]");
const periodButtons = document.querySelectorAll("[data-months]");
const integer = new Intl.NumberFormat("ja-JP", { maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat("ja-JP", { notation: "compact", maximumFractionDigits: 2 });
const yen = n => `${integer.format(n)} 円`;
const storageKey = "sekaiBestCalc";
const unitsPerQuote = 10000;
const ordinaryTaxRate = .20315;
const scenarioRates = [0, 50, 100, 150, 200];
let account = "taxable";
let months = 12;
let result = null;

const fundFeedUrl = "https://raw.githubusercontent.com/katokoji228/sekai-best/refs/heads/codex/fund-data/fund-data.json";
const fundStorageKey = "sekaiBestOfficialFundData";
let fundData = null;
let refreshingFund = false;
let navEditRevision = 0;

function calculate() {
  const terms = purchaseTerms();
  const units = holdings(terms);
  const dist = $("distribution").valueAsNumber;
  result = units !== null && validDistribution(dist) ? estimate(units, dist) : null;
  $("netMonthlyUnit").hidden = !result;
  $("netMonthlyLabel").textContent = account === "taxable"
    ? "毎月の受取分配金（税引後・概算）"
    : "毎月の受取分配金（非課税の仮定・参考）";
  $("share").disabled = !result;
  $("taxHint").textContent = account === "taxable"
    ? "課税口座：分配金が全額普通分配金と仮定し、税率20.315％で概算。"
    : "比較用に税金を0円と仮定します。NISAでの買付を想定した試算ではありません。";
  if (result) {
    const { units, gross, tax, net } = result;
    $("netMonthly").textContent = integer.format(net);
    $("units").textContent = `${integer.format(Math.floor(units))} 口`;
    $("gross").textContent = yen(gross);
    $("tax").textContent = yen(tax);
    $("net").textContent = yen(net);
    $("grossYear").textContent = yen(gross * 12);
    $("netYear").textContent = yen(net * 12);
    save();
  } else {
    outputs.forEach(id => { $(id).textContent = id === "netMonthly" ? "入力を確認" : "—"; });
  }
  renderCharts();
  renderScenarios(units, dist);
  renderGoal(terms, dist);
}

function purchaseTerms() {
  const nav = $("nav").valueAsNumber;
  const fee = $("fee").valueAsNumber;
  if (![nav, fee].every(Number.isFinite) || nav < 1 || fee < 0 || fee > 99.99) return null;
  return { nav, investedFraction: 1 - fee / 100 };
}

function unitsForAmount(amount, { nav, investedFraction }) {
  return amount * investedFraction / nav * unitsPerQuote;
}

function holdings(terms) {
  const amount = $("amount").valueAsNumber;
  if (!terms || !Number.isFinite(amount) || amount < 1) return null;
  const units = unitsForAmount(amount, terms);
  return units <= Number.MAX_SAFE_INTEGER ? units : null;
}

function validDistribution(dist) {
  return Number.isFinite(dist) && dist >= 0;
}

function estimate(units, dist) {
  const gross = units / unitsPerQuote * dist;
  if (gross * 12 > Number.MAX_SAFE_INTEGER) return null;
  const tax = account === "taxable" ? gross * ordinaryTaxRate : 0;
  return { units, gross, tax, net: gross - tax };
}

function renderScenarios(units, currentDist) {
  $("scenarioEmpty").hidden = units !== null;
  $("scenarioTable").hidden = units === null;
  if (units === null) return;

  const distributions = [...new Set([...scenarioRates, ...(validDistribution(currentDist) ? [currentDist] : [])])];
  distributions.sort((a, b) => a - b);
  const scenarios = distributions.map(dist => ({ dist, net: estimate(units, dist)?.net }));
  const maximum = Math.max(...scenarios.map(({ net }) => net ?? 0));
  const rows = scenarios.map(({ dist, net }) => {
    const row = document.createElement("tr");
    const rate = document.createElement("th");
    rate.scope = "row";
    // Leave custom fractional distributions exact rather than labeling them as a rounded preset.
    rate.textContent = `${dist.toLocaleString("ja-JP", { maximumSignificantDigits: 17 })} 円`;
    if (dist === currentDist) {
      row.className = "is-current";
      const tag = document.createElement("span");
      tag.className = "scenario-tag";
      tag.textContent = "設定中";
      rate.append(tag);
    }
    const payout = document.createElement("td");
    const value = document.createElement("strong");
    value.className = "scenario-value";
    value.textContent = net === undefined ? "試算範囲外" : yen(net);
    payout.append(value);
    if (net !== undefined) {
      const track = document.createElement("span");
      const fill = document.createElement("span");
      track.className = "scenario-track";
      track.setAttribute("aria-hidden", "true");
      fill.className = "scenario-fill";
      fill.style.width = `${maximum > 0 ? net / maximum * 100 : 0}%`;
      track.append(fill);
      payout.append(track);
    }
    row.append(rate, payout);
    return row;
  });
  $("scenarioRows").replaceChildren(...rows);
}

function renderGoal(terms = purchaseTerms(), dist = $("distribution").valueAsNumber) {
  const target = $("target").valueAsNumber;
  const message = $("goalMessage");
  const results = $("goalResults");
  results.hidden = true;
  message.hidden = false;
  if (!Number.isSafeInteger(target) || target < 1) {
    message.textContent = "月の目標手取りを1円以上の整数で入力してください。";
    return;
  }
  if (!terms || !validDistribution(dist)) {
    message.textContent = "基準価額・手数料・分配金を確認してください。";
    return;
  }
  if (dist === 0) {
    message.textContent = "分配金が0円の条件では、この目標額を受け取れません。";
    return;
  }
  const netPerQuote = estimate(unitsPerQuote, dist)?.net;
  let requiredUnits = Math.ceil(target / netPerQuote * unitsPerQuote);
  if (estimate(requiredUnits, dist)?.net < target) requiredUnits++;
  else if (requiredUnits > 1 && estimate(requiredUnits - 1, dist)?.net >= target) requiredUnits--;
  let requiredAmount = Math.ceil(requiredUnits / unitsPerQuote * terms.nav / terms.investedFraction);
  // Correct a floating point boundary if rounding the budget still leaves the acquired units short.
  if (Math.floor(unitsForAmount(requiredAmount, terms)) < requiredUnits) requiredAmount++;
  if (!Number.isSafeInteger(requiredUnits) || !Number.isSafeInteger(requiredAmount)
      || requiredUnits < 1 || requiredAmount < 1
      || Math.floor(unitsForAmount(requiredAmount, terms)) < requiredUnits
      || (estimate(requiredUnits, dist)?.net ?? 0) < target) {
    message.textContent = "この条件で必要な金額は、試算できる範囲を超えています。";
    return;
  }
  $("goalUnits").textContent = `${integer.format(requiredUnits)} 口`;
  $("goalAmount").textContent = yen(requiredAmount);
  message.hidden = true;
  results.hidden = false;
}

const displayDate = iso => {
  const [year, month, day] = iso.split("-").map(Number);
  return `${year}年${month}月${day}日`;
};

function setDate(element, iso) {
  element.dateTime = iso;
  element.textContent = displayDate(iso);
}

function isIsoDay(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function isFundData(data) {
  if (data?.fundCode !== "312901" || !isIsoDay(data.checkedOn)
      || !isIsoDay(data.nav?.date) || data.nav.date > data.checkedOn
      || !Number.isSafeInteger(data.nav.amount) || data.nav.amount <= 0
      || !Array.isArray(data.rows) || !data.rows.length) return false;
  return data.rows.every((row, index) => Array.isArray(row) && row.length === 2
    && isIsoDay(row[0]) && row[0] <= data.checkedOn
    && Number.isSafeInteger(row[1]) && row[1] >= 0
    && (index === 0 || row[0] < data.rows[index - 1][0]));
}

function canReplaceFundData(next, previous) {
  if (!previous) return true;
  if (next.checkedOn < previous.checkedOn || next.nav.date < previous.nav.date) return false;
  const settlements = new Set(next.rows.map(([date]) => date));
  return previous.rows.every(([date]) => settlements.has(date));
}

function initialFundData() {
  const bundled = typeof bundledFundData !== "undefined" && isFundData(bundledFundData) ? bundledFundData : null;
  try {
    const saved = JSON.parse(localStorage.getItem(fundStorageKey));
    if (isFundData(saved) && canReplaceFundData(saved, bundled)) return saved;
  } catch { /* Use the bundled data if storage is unavailable or invalid. */ }
  return bundled;
}

function setFundStatus(id, text, error = false) {
  const status = $(id);
  status.textContent = text;
  status.dataset.error = String(error);
}

function applyFundNav() {
  if (!fundData) return;
  const { date, amount } = fundData.nav;
  navEditRevision++;
  $("nav").value = amount;
  calculate();
  setFundStatus("navFeedStatus", `${displayDate(date)}の基準価額 ${yen(amount)} を試算に反映しました。`);
}

async function refreshFundData(applyNav) {
  if (refreshingFund) return;
  const revisionAtStart = navEditRevision;
  const statusId = applyNav ? "navFeedStatus" : "historyFeedStatus";
  refreshingFund = true;
  $("refreshNav").disabled = true;
  $("refreshHistory").disabled = true;
  setFundStatus(statusId, "公式データの配信分を取得しています…");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(fundFeedUrl, { cache: "no-store", credentials: "omit", signal: controller.signal });
    if (!response.ok) throw new Error("Fund feed unavailable");
    const snapshot = await response.json();
    if (!isFundData(snapshot) || !canReplaceFundData(snapshot, fundData)) throw new Error("Invalid or outdated fund feed");
    fundData = snapshot;
    try { localStorage.setItem(fundStorageKey, JSON.stringify(snapshot)); } catch { /* Optional offline storage. */ }
    renderFundData();
    if (!applyNav) {
      setFundStatus(statusId, `分配履歴を更新しました（配信データ確認日：${displayDate(snapshot.checkedOn)}）。`);
    } else if (revisionAtStart !== navEditRevision) {
      setFundStatus(statusId, "表示額を更新しました。入力中の基準価額は変更していません。");
    } else {
      applyFundNav();
    }
  } catch {
    if (applyNav) {
      setFundStatus(statusId, fundData
        ? "更新データを取得できませんでした。入力値は変更していません。表示額は日付を確認して反映できます。"
        : "更新データを取得できませんでした。基準価額は手入力できます。", true);
    } else {
      setFundStatus(statusId, fundData
        ? "更新データを取得できませんでした。保存済みの分配履歴を表示しています。"
        : "更新データを取得できませんでした。公式ページで分配履歴を確認できます。", true);
    }
  } finally {
    clearTimeout(timeout);
    refreshingFund = false;
    $("refreshNav").disabled = false;
    $("refreshHistory").disabled = false;
  }
}

function renderFundData() {
  if (!fundData) return;
  const { nav, rows, checkedOn } = fundData;
  setDate($("fundNavDate"), nav.date);
  $("fundNavAmount").textContent = yen(nav.amount);
  $("fundQuote").hidden = false;
  $("applyShownNav").hidden = false;

  const [latestDate, latestAmount] = rows[0];
  setDate($("historyLatestDate"), latestDate);
  setDate($("historyVerifiedOn"), checkedOn);
  $("historyLatestAmount").textContent = yen(latestAmount);
  $("historySummary").textContent = `分配金履歴を見る（全${rows.length}期）`;
  const range = $("historyRange");
  const previousRange = range.value;
  const years = [...new Set(rows.map(([date]) => date.slice(0, 4)))];
  range.replaceChildren(new Option("直近12期", "recent"), new Option("全期間", "all"),
    ...years.map(year => new Option(`${year}年`, year)));
  if (["recent", "all", ...years].includes(previousRange)) range.value = previousRange;
  renderHistoryRows();
  $("historyEmpty").hidden = true;
  $("historyBody").hidden = false;
}

function renderHistoryRows() {
  if (!fundData) return;
  const selection = $("historyRange").value;
  const { rows } = fundData;
  const selected = selection === "recent" ? rows.slice(0, 12)
    : selection === "all" ? rows : rows.filter(([date]) => date.startsWith(`${selection}-`));
  const fragment = document.createDocumentFragment();
  for (const [date, amount] of selected) {
    const row = document.createElement("tr");
    const time = document.createElement("time");
    setDate(time, date);
    row.insertCell().append(time);
    row.insertCell().textContent = yen(amount);
    fragment.append(row);
  }
  $("historyRows").replaceChildren(fragment);
}

// Choose readable axis intervals while keeping a common zero baseline.
function tickStep(total) {
  const minimum = Math.max(1, total / 4);
  const magnitude = 10 ** Math.floor(Math.log10(minimum));
  const factor = [1, 2, 2.5, 5, 10].find(n => n * magnitude >= minimum);
  return Math.ceil(factor * magnitude);
}

function renderCharts() {
  $("chartEmpty").hidden = Boolean(result);
  $("chartBody").hidden = !result;
  if (!result) return;

  const { gross, tax, net } = result;
  const total = net * months;
  const step = tickStep(total);
  const monthInterval = months === 12 ? 3 : months === 6 ? 2 : 1;
  $("cumulativePeriod").textContent = `${months}か月の合計`;
  $("cumulativeTotal").textContent = yen(total);

  const axis = $("trendAxis");
  const plot = $("trendPlot");
  const monthLabels = $("trendMonths");
  axis.replaceChildren();
  plot.replaceChildren();
  monthLabels.replaceChildren();
  plot.style.setProperty("--months", months);
  monthLabels.style.setProperty("--months", months);
  plot.classList.toggle("is-zero", total === 0);
  for (let i = total === 0 ? 4 : 0; i <= 4; i++) {
    const label = document.createElement("span");
    const value = (4 - i) * step;
    label.style.top = `${i * 25}%`;
    label.textContent = step * 4 >= 1000000 ? compact.format(value) : integer.format(value);
    axis.append(label);
  }
  for (let month = 1; month <= months; month++) {
    const bar = document.createElement("span");
    bar.className = "trend-bar";
    bar.style.height = `${net * month / (4 * step) * 100}%`;
    bar.title = `${month}か月：${yen(net * month)}`;
    plot.append(bar);
    if (month === 1 || month % monthInterval === 0) {
      const label = document.createElement("span");
      label.style.gridColumn = month;
      label.textContent = month;
      monthLabels.append(label);
    }
  }

  const taxPercent = gross > 0 ? tax / gross * 100 : 0;
  $("chartGross").textContent = yen(gross);
  $("chartNet").textContent = yen(net);
  $("chartTax").textContent = yen(tax);
  $("netSegment").style.width = `${gross > 0 ? 100 - taxPercent : 0}%`;
  $("taxSegment").style.width = `${taxPercent}%`;
}

function save() {
  const data = { account, months };
  fields.forEach(id => { data[id] = $(id).value; });
  try { localStorage.setItem(storageKey, JSON.stringify(data)); } catch { /* Storage is optional. */ }
}

function restore() {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey) || "null");
    if (!data) return;
    fields.forEach(id => { if (data[id] !== undefined) $(id).value = data[id]; });
    account = data.account === "exempt" ? "exempt" : "taxable";
    months = [3, 6, 12].includes(data.months) ? data.months : 12;
  } catch { /* Use defaults if storage is unavailable. */ }
}

function selectButton(buttons, isSelected) {
  buttons.forEach(button => {
    const selected = isSelected(button);
    button.classList.toggle("active", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
}

function syncSelections() {
  selectButton(accountButtons, button => button.dataset.account === account);
  selectButton(periodButtons, button => Number(button.dataset.months) === months);
}

fields.forEach(id => $(id).addEventListener("input", () => {
  if (id === "nav") navEditRevision++;
  calculate();
}));
$("refreshNav").addEventListener("click", () => refreshFundData(true));
$("applyShownNav").addEventListener("click", applyFundNav);
$("refreshHistory").addEventListener("click", () => refreshFundData(false));
$("historyRange").addEventListener("change", renderHistoryRows);
$("target").addEventListener("input", () => renderGoal());
document.querySelectorAll("[data-dist]").forEach(button => button.addEventListener("click", () => {
  $("distribution").value = button.dataset.dist;
  calculate();
}));
accountButtons.forEach(button => button.addEventListener("click", () => {
  account = button.dataset.account;
  syncSelections();
  calculate();
}));
periodButtons.forEach(button => button.addEventListener("click", () => {
  months = Number(button.dataset.months);
  syncSelections();
  renderCharts();
  save();
}));
$("reset").addEventListener("click", () => {
  navEditRevision++;
  setFundStatus("navFeedStatus", "");
  [...fields, "target"].forEach(id => { $(id).value = $(id).defaultValue; });
  account = "taxable";
  months = 12;
  syncSelections();
  calculate();
});
$("share").addEventListener("click", async () => {
  if (!result) return;
  const title = "世界のベスト 分配金試算";
  const text = `${title}\n買付金額：${yen($("amount").valueAsNumber)}\n基準価額：${$("nav").value}円\n分配金：${$("distribution").value}円／1万口\n税区分：${account === "exempt" ? "非課税の仮定（参考）" : "課税口座"}\n毎月受取額（概算）：${yen(result.net)}`;
  try {
    if (navigator.share) await navigator.share({ title, text });
    else {
      await navigator.clipboard.writeText(text);
      alert("計算結果をコピーしました");
    }
  } catch { /* The user may cancel sharing. */ }
});

restore();
syncSelections();
calculate();
fundData = initialFundData();
renderFundData();
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}
