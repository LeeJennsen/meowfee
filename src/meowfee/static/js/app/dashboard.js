// app/dashboard — the admin dashboard (Settings → Admin): active people, growth,
// sign-ins, retention, devices, what people use, countries and what gets made.
// Counts only: never anyone's messages, notes, photos or places.
import { h, trustedHTML, esc } from "../core.js";
import { card, segmented, button } from "../ui/kit.js";
import { PALETTE } from "../core/charts.js";
import { api } from "../application/remote.js";

const NAMES = {
  home: "Home", chat: "Chat", friends: "Friends", community: "Community", pet: "Pet", map: "Map", life: "Life", play: "Play", settings: "Settings", updates: "Updates", feedback: "Feedback",
};
const pct = (x) => (x == null ? "–" : `${x}%`);
const num = (n) => (n == null ? "–" : Number(n).toLocaleString());
const area = (a) => { const [p, t] = a.split("/"); return t ? `${NAMES[p] || p} › ${t.replace(/[-_]/g, " ")}` : NAMES[p] || p; };

/** A line chart of one or more series: [{ name, color, values: [..] }], labels: [..]. */
function lines(series, labels, { height = 160 } = {}) {
  const w = 640, hgt = height, pad = 28;
  const max = Math.max(1, ...series.flatMap((s) => s.values));
  const x = (i) => pad + (i * (w - pad - 8)) / Math.max(1, labels.length - 1);
  const y = (v) => hgt - 20 - (v / max) * (hgt - 34);
  const grid = [0, 0.5, 1].map((f) => `<line x1="${pad}" x2="${w - 8}" y1="${y(max * f)}" y2="${y(max * f)}" class="dg"/><text x="${pad - 6}" y="${y(max * f) + 4}" text-anchor="end" class="dt">${Math.round(max * f)}</text>`).join("");
  const ticks = labels.map((l, i) => (i % Math.ceil(labels.length / 6) === 0 || i === labels.length - 1 ? `<text x="${x(i)}" y="${hgt - 4}" text-anchor="middle" class="dt">${esc(l)}</text>` : "")).join("");
  const paths = series.map((s) => {
    const d = s.values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
    const fill = s.fill ? `<path d="${d}L${x(s.values.length - 1)},${y(0)}L${x(0)},${y(0)}Z" fill="${s.color}" opacity=".14"/>` : "";
    return `${fill}<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2.2" stroke-linejoin="round"/>`;
  }).join("");
  const legend = h("div.dash-legend", series.map((s) => h("span", h("i", { style: { background: s.color } }), s.name)));
  return h("div.dash-chart", trustedHTML("div", `<svg viewBox="0 0 ${w} ${hgt}" preserveAspectRatio="none" role="img">${grid}${paths}${ticks}</svg>`), legend);
}

/** Horizontal bars: [[label, value, sub?]] */
function hbars(rows, { fmt = num } = {}) {
  const max = Math.max(1, ...rows.map((r) => r[1]));
  return h("div.dash-hbars", rows.map(([l, v, sub], i) => h("div.dash-hbar",
    h("span.dash-hl.no-i18n", l), h("span.dash-ht", h("i", { style: { width: `${(v / max) * 100}%`, background: PALETTE[i % PALETTE.length] } })), h("b", fmt(v)), sub ? h("small.muted", sub) : null)));
}

function tile(label, value, sub, tone) {
  return h("div.dash-tile" + (tone ? "." + tone : ""), h("small", label), h("b", value), sub ? h("span", sub) : null);
}

export async function dashboard(box) {
  let span = 60;
  const draw = async () => {
    box.replaceChildren(h("div.chat-loading", h("span.spinner"), "Crunching numbers…"));
    let d;
    try { d = await api(`/api/admin/analytics?span=${span}`); } catch (e) { box.replaceChildren(h("p.warn-text", e.message)); return; }
    const t = d.totals, s = d.series, r = d.retention;
    const lab = s.map((x) => x.day.slice(5).replace("-", "/"));
    const last = (k, n) => s.slice(-n).reduce((a, x) => a + x[k], 0);
    box.replaceChildren(
      h("div.row.between.wrap", segmented([["30", "30 days"], ["60", "60 days"], ["90", "90 days"], ["180", "180 days"]], String(span), (v) => { span = Number(v); draw(); }, { label: "Period", small: true }),
        button("Refresh", draw, { icon: "refresh" })),
      h("div.dash-tiles",
        tile("People", num(t.users), `+${num(t.new_7d)} this week · +${num(t.new_30d)} this month`),
        tile("Active today", num(t.dau), "daily active (DAU)"),
        tile("Active this week", num(t.wau), "weekly active (WAU)"),
        tile("Active this month", num(t.mau), "monthly active (MAU)"),
        tile("Stickiness", pct(t.stickiness), "average DAU ÷ MAU"),
        tile("Day-1 retention", pct(r.d1.pct), `${r.d1.back} of ${r.d1.n} came back next day`),
        tile("Day-7 retention", pct(r.d7.pct), `${r.d7.back} of ${r.d7.n}`),
        tile("Day-30 retention", pct(r.d30.pct), `${r.d30.back} of ${r.d30.n}`),
        tile("In a couple", num(t.paired), `${num(t.couples)} spaces`),
        tile("Dormant", num(t.dormant_30d), "not seen in 30 days", t.dormant_30d ? "warn" : ""),
        tile("Messages", num(t.messages_30d), "last 30 days"),
        tile("Things saved", num(t.items_30d), "plans, spending, notes… (30 days)"),
        tile("Media stored", `${num(t.media_mb)} MB`, ""),
        tile("Open feedback", num(t.feedback_open), "tickets to answer", t.feedback_open ? "warn" : ""),
        tile("Suspended", num(t.suspended), "")),
      card({ title: "Active people", icon: "chart" }, lines([
        { name: "Active that day", color: PALETTE[0], values: s.map((x) => x.active), fill: true },
        { name: "Active in the 7 days before", color: PALETTE[3], values: s.map((x) => x.wau) },
      ], lab)),
      card({ title: "Growth and sign-ins", icon: "users" }, lines([
        { name: `Sign-ups (${num(last("signups", span))})`, color: PALETTE[2], values: s.map((x) => x.signups), fill: true },
        { name: `Sign-ins (${num(last("signins", span))})`, color: PALETTE[1], values: s.map((x) => x.signins) },
      ], lab, { height: 140 }),
      h("div.dash-two",
        h("div", h("h4", "Sign-ins by method"), Object.keys(d.signins).length ? hbars(Object.entries(d.signins)) : h("small.muted", "None in this period")),
        h("div", h("h4", "Sign-ups by method"), Object.keys(d.signups_by).length ? hbars(Object.entries(d.signups_by)) : h("small.muted", "None in this period")))),
      card({ title: "Retention", icon: "refresh" },
        h("p.muted", h("small", `Came back within a week: ${pct(r.week.pct)} (${r.week.back}/${r.week.n}) · within a month: ${pct(r.month.pct)} (${r.month.back}/${r.month.n})`)),
        h("div.dash-cohort-wrap", h("table.dash-cohort",
          h("thead", h("tr", h("th", "Joined week of"), h("th", "People"), ...Array.from({ length: 8 }, (_, i) => h("th", i ? `W${i}` : "W0")))),
          h("tbody", d.cohorts.map((c) => h("tr", h("td", new Date(c.week).toLocaleDateString([], { day: "numeric", month: "short" })), h("td", String(c.size)),
            ...Array.from({ length: 8 }, (_, i) => { const v = c.weeks[i]; return h("td.dash-cell", { style: v != null && c.size ? { background: `color-mix(in srgb, var(--me) ${Math.round(v * 0.85)}%, transparent)` } : {} }, v != null && c.size ? `${v}%` : ""); })))))),
        h("small.muted", "Each row: people who joined that week, and the share active in each week after (W0 = the week they joined).")),
      card({ title: "What people use (last 30 days)", icon: "list" },
        h("div.dash-two",
          h("div", h("h4", "Places"), Object.keys(d.places).length ? hbars(Object.entries(d.places).map(([k, v]) => [NAMES[k] || k, v])) : h("small.muted", "No data yet")),
          h("div", h("h4", "Top screens (opens · people)"), d.areas.length ? hbars(d.areas.slice(0, 15).map((a) => [area(a.area), a.opens, `${a.people} 👤`])) : h("small.muted", "No data yet")))),
      card({ title: "When and where", icon: "globe" },
        h("div.dash-two",
          h("div", h("h4", "Average active people by weekday"), hbars(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((l, i) => [l, d.weekdays[i] || 0]), { fmt: (v) => String(v) })),
          h("div", h("h4", "Devices (last 30 days)"), Object.keys(d.devices).length ? hbars(Object.entries(d.devices).map(([k, v]) => [{ android: "Android", ios: "iPhone/iPad", windows: "Windows", mac: "Mac", linux: "Linux", web: "Other" }[k] || k, v])) : h("small.muted", "No data yet"))),
        h("h4", "Countries"), hbars(Object.entries(d.countries).map(([k, v]) => [k === "?" ? "Not set" : k, v]))),
      card({ title: "What gets made (last 30 days)", icon: "sparkle" }, Object.keys(d.kinds).length ? hbars(Object.entries(d.kinds)) : h("small.muted", "Nothing yet")),
      h("small.muted", "Counts only. Admins never see anyone's messages, notes, photos or places."));
  };
  await draw();
}
