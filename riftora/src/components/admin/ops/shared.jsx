export const fmtTime = (t) => (t ? String(t).slice(0, 5) : "");
export const dateRange = (a, b) => (b && b !== a ? `${a} → ${b}` : a);
export const errText = (error, fallback = "That wasn't saved.") => {
  const m = error?.message ?? "";
  const clean = m.split("\n")[0];
  // Our own database rules are written to be read by people; anything else stays generic.
  return /^(A |An |Capacity|Invalid|That|This|Not enough|Cannot|You |Guide|Only|Departure)/.test(clean) ? clean : fallback;
};

export function csvDownload(filename, rows) {
  const esc = (v) => {
    let s = v === null || v === undefined ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // stop spreadsheet formula injection
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const blob = new Blob([rows.map((r) => r.map(esc).join(",")).join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
