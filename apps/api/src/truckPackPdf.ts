import PDFDocument from 'pdfkit';
import { totals, rowWeights, restraintLoss, restraintThickness, DEFAULT_RESTRAINT_SETTINGS, type Item, type Unplaced, type Restraint, type RestraintSettings } from './truckPack';

export type PlanForPdf = {
  company: string; name: string; eventName: string | null; truckName: string;
  length: number; width: number; height: number; payload: number;
  items: Item[]; unplaced: Unplaced[]; notes: string | null; updatedAt: Date;
  restraints?: Restraint[]; restraintSettings?: RestraintSettings;
};

const W = 792, H = 612, M = 30, CW = W - 2 * M;
const ftin = (v: number) => { const t = Math.round(v); return `${Math.floor(t / 12)}' ${t % 12}"`; };
const r1 = (v: number) => Math.round(v * 10) / 10;
const lbs = (v: number) => Math.round(v).toLocaleString('en-US');
const kLb = (v: number) => (v < 1000 ? String(Math.round(v)) : `${r1(v / 1000)}k`);

/** A one-truck load sheet: plan, side view and weight per row on page one, then the load order with tick boxes. */
export function renderTruckPackPdf(p: PlanForPdf): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'LETTER', layout: 'landscape', margin: 0, bufferPages: true, info: { Title: `${p.name} · truck pack`, Author: p.company } });
  const chunks: Buffer[] = [];
  doc.on('data', (b: Buffer) => chunks.push(b));
  const done = new Promise<Buffer>((res) => doc.on('end', () => res(Buffer.concat(chunks))));

  const rows = [...p.items].sort((a, b) => a.x - b.x || a.y - b.y);
  const num = new Map(rows.map((it, i) => [it.uid, i + 1]));
  const t = totals(rows);
  const front = rows.reduce((s, it) => s + (it.x + it.l / 2 < p.length / 2 ? it.q * it.lb : 0), 0);
  const over = t.weight > p.payload;
  const rs = p.restraints ?? [], rset = p.restraintSettings ?? DEFAULT_RESTRAINT_SETTINGS;
  const loss = restraintLoss(rs, rset, p);
  const thick = (r: Restraint) => restraintThickness(r, rset);
  const barZ = Math.min(p.height - 6, 48);

  const text = (s: string, x: number, y: number, size: number, o: { bold?: boolean; color?: string; align?: 'left' | 'center' | 'right' } = {}) => {
    doc.font(o.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size).fillColor(o.color ?? '#111418');
    const wd = doc.widthOfString(s);
    const x0 = o.align === 'right' ? x - wd : o.align === 'center' ? x - wd / 2 : x;
    // Placed by hand with no box width, so pdfkit never wraps a label onto a second line.
    doc.text(s, x0, y, { lineBreak: false });
  };
  const fit = (s: string, size: number, bold: boolean, max: number) => {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size);
    if (doc.widthOfString(s) <= max) return s;
    while (s.length > 1 && doc.widthOfString(s + '…') > max) s = s.slice(0, -1);
    return s + '…';
  };
  const box = (x: number, y: number, w: number, h: number, fill: string | null, stroke: string | null, lw = 0.75) => {
    doc.save().lineWidth(lw).rect(x, y, w, h);
    if (fill && stroke) doc.fillAndStroke(fill, stroke); else if (fill) doc.fill(fill); else if (stroke) doc.stroke(stroke);
    doc.restore();
  };
  const line = (x1: number, y1: number, x2: number, y2: number, color: string, lw = 0.75, dash?: number) => {
    doc.save().lineWidth(lw).moveTo(x1, y1).lineTo(x2, y2);
    if (dash) doc.dash(dash, { space: dash });
    doc.stroke(color).restore();
  };
  const header = (sub: string) => {
    box(0, 0, W, 52, '#111418', null);
    text(p.company || 'LaborOps', M, 12, 15, { bold: true, color: '#FFFFFF' });
    const cw = doc.font('Helvetica-Bold').fontSize(15).widthOfString(p.company || 'LaborOps');
    text(`Truck pack load sheet${sub ? ' · ' + sub : ''}`, M + cw + 10, 14, 12, { color: '#C9D2DC' });
    text(fit(p.name + (p.eventName ? ` · ${p.eventName}` : ''), 10, true, 420), M, 33, 10, { bold: true, color: '#F5A524' });
    text(`${p.truckName} · inside ${r1(p.length)}" L × ${r1(p.width)}" W × ${r1(p.height)}" H`, W - M, 13, 9, { color: '#C9D2DC', align: 'right' });
    text(`Printed ${new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })}`, W - M, 33, 9, { color: '#8A97A6', align: 'right' });
  };

  // ---- Page 1: summary, plan, side view, weight per row
  header('');
  const tiles: [string, string, boolean?][] = [
    ['Cases loaded', `${t.count} (${rows.length} positions)`],
    ['Linear feet', `${ftin(t.used)} of ${ftin(p.length)}`],
    ['Floor / cube used', `${Math.round((t.floor / (p.length * p.width)) * 100)}% / ${Math.round((t.cube / (p.length * p.width * p.height)) * 100)}%`],
    ['Total weight', `${lbs(t.weight)} lb`],
    ['Payload limit', `${lbs(p.payload)} lb${over ? ' (OVER)' : ''}`, over],
    ['Center of gravity', t.weight ? `${ftin(t.cgX)} from nose` : 'n/a'],
    ['Front / rear half', t.weight ? `${Math.round((front / t.weight) * 100)}% / ${Math.round(((t.weight - front) / t.weight) * 100)}%` : 'n/a'],
    ['Straps & load bars', `${loss.bars} bars · ${loss.straps} straps · ${ftin(loss.len)}`],
  ];
  const tw = (CW - 7 * 6) / 8;
  tiles.forEach(([k, v, red], i) => {
    const x = M + i * (tw + 6);
    box(x, 62, tw, 40, '#F3F5F8', '#D5DAE1', 0.5);
    text(k, x + 6, 68, 7, { color: '#5B6573' });
    text(fit(v, 9, true, tw - 10), x + 6, 84, 9, { bold: true, color: red ? '#C62828' : '#111418' });
  });

  const sc = Math.min(CW / p.length, 300 / (p.width + p.height));
  const pw = p.length * sc, ox = M + (CW - pw) / 2, y0 = 142, fh = p.width * sc;
  text('PLAN VIEW · TOP DOWN', M, y0 - 28, 8, { bold: true });
  text('Numbers match the load order on the next page', W - M, y0 - 28, 7, { color: '#5B6573', align: 'right' });
  text('NOSE / BULKHEAD', ox, y0 - 16, 6.5, { bold: true, color: '#5B6573' });
  text('CURB SIDE', ox + pw / 2, y0 - 16, 6.5, { bold: true, color: '#5B6573', align: 'center' });
  text('REAR DOORS', ox + pw, y0 - 16, 6.5, { bold: true, color: '#5B6573', align: 'right' });
  box(ox, y0, pw, fh, '#FAFBFC', '#333A44', 1.2);
  for (let f = 4; f * 12 < p.length; f += 4) {
    line(ox + f * 12 * sc, y0, ox + f * 12 * sc, y0 + fh, '#C8CED6', 0.4, 2);
    text(`${f}'`, ox + f * 12 * sc, y0 + fh + 3, 6, { color: '#5B6573', align: 'center' });
  }
  for (const it of rows) {
    const x = ox + it.x * sc, y = y0 + it.y * sc, w = it.l * sc, h = it.w * sc;
    box(x, y, w, h, it.color, '#222831', 0.6);
    const sz = Math.max(5, Math.min(9, h * 0.38, w * 0.38));
    text(String(num.get(it.uid)), x + w / 2, y + h / 2 - sz * 0.55, sz, { bold: true, color: '#0B0F14', align: 'center' });
    if (h > sz * 2.6 && w > 22) text(fit(it.code + (it.q > 1 ? ` ×${it.q}` : ''), sz * 0.7, false, w - 2), x + w / 2, y + h / 2 + sz * 0.45, sz * 0.7, { color: '#1D232B', align: 'center' });
  }
  for (const r of rs) {
    const rx = ox + r.x * sc, rw = Math.max(1.2, thick(r) * sc);
    if (r.kind === 'bar') box(rx, y0, rw, fh, '#8C99A8', '#333A44', 0.4); else box(rx, y0, rw, fh, '#F5A524', null);
  }
  if (t.weight) {
    const cx = ox + t.cgX * sc, cy = y0 + t.cgY * sc;
    line(cx, y0 - 3, cx, y0 + fh + 3, '#C62828', 0.8, 3);
    line(cx - 5, cy - 5, cx + 5, cy + 5, '#C62828', 1.4);
    line(cx - 5, cy + 5, cx + 5, cy - 5, '#C62828', 1.4);
    text('CG', cx + 4, y0 - 10, 6.5, { bold: true, color: '#C62828' });
  }
  text('DRIVER SIDE', ox + pw / 2, y0 + fh + 12, 6.5, { bold: true, color: '#5B6573', align: 'center' });

  const y1 = y0 + fh + 40, eh = p.height * sc;
  text('SIDE ELEVATION · FROM DRIVER SIDE', M, y1 - 14, 8, { bold: true });
  box(ox, y1, pw, eh, '#FAFBFC', '#333A44', 1.2);
  line(ox, y1, ox + pw, y1, '#5B6573', 0.8, 4);
  for (const it of [...rows].sort((a, b) => a.y - b.y)) {
    const x = ox + it.x * sc, w = it.l * sc, hh = it.q * it.ch * sc, base = y1 + eh;
    box(x, base - hh, w, hh, it.color, '#222831', 0.5);
    for (let k = 1; k < it.q; k++) line(x, base - k * it.ch * sc, x + w, base - k * it.ch * sc, '#222831', 0.3);
  }
  for (const r of rs) {
    const rx = ox + r.x * sc, rw = Math.max(1.2, thick(r) * sc);
    if (r.kind === 'bar') box(rx, y1 + eh - barZ * sc - 2, rw, 3, '#5B6573', null);
    else line(rx + rw / 2, y1 + 2, rx + rw / 2, y1 + eh, '#E0941A', 1.2, 3);
  }

  const y2 = y1 + eh + 26, rl = rowWeights(rows, p.length), mr = Math.max(1, ...rl), bh = H - 28 - y2;
  text('WEIGHT PER 4 FT ROW (LB)', M, y2 - 14, 8, { bold: true });
  line(ox, y2 + bh, ox + pw, y2 + bh, '#333A44', 0.8);
  rl.forEach((w, i) => {
    if (!w) return;
    const h = Math.max(1, (w / mr) * (bh - 10)), x = ox + i * 48 * sc + 1.5, bw = 48 * sc - 3;
    box(x, y2 + bh - h, bw, h, '#9EC1E0', '#4C6A85', 0.4);
    if (bw > 14) text(kLb(w), x + bw / 2, y2 + bh - h - 8, 5.5, { color: '#333A44', align: 'center' });
  });

  // ---- Load order
  const cols: [string, number][] = [['', 18], ['#', 24], ['Case', 210], ['Qty', 30], ['From nose', 62], ['From curb', 58], ['L × W (in)', 74], ['Stack H', 52], ['Weight (lb)', 62], ['Notes', 0]];
  cols[cols.length - 1][1] = CW - cols.reduce((s, c) => s + c[1], 0);
  let ty = 0;
  const tableHead = () => {
    doc.addPage({ size: 'LETTER', layout: 'landscape', margin: 0 });
    header('load order');
    text('Load in this order, nose first and curb side first. Tick each line as it goes on the truck.', M, 62, 8, { color: '#5B6573' });
    ty = 80;
    box(M, ty, CW, 16, '#111418', null);
    let x = M;
    for (const [k, w] of cols) { text(k, x + 4, ty + 4.5, 7.5, { bold: true, color: '#FFFFFF' }); x += w; }
    ty += 16;
  };
  tableHead();
  const seq: ({ it: Item; r?: undefined; x: number } | { r: Restraint; it?: undefined; x: number })[] = [
    ...rows.map((it) => ({ it, x: it.x })), ...rs.map((r) => ({ r, x: r.x - 0.001 })),
  ].sort((a, b) => a.x - b.x);
  seq.forEach((row, i) => {
    if (ty > H - 44) tableHead();
    if (i % 2) box(M, ty, CW, 16, '#F3F5F8', null);
    if (row.r) {
      const r = row.r, isBar = r.kind === 'bar';
      const rc = ['', '', isBar ? 'Load bar (across the trailer)' : 'Ratchet strap (across the row)', '1', ftin(r.x), 'wall to wall', `${r1(thick(r))} × ${r1(p.width)}`, isBar ? `at ~${barZ}"` : 'row face', '—', ''];
      let xr = M;
      rc.forEach((v, ci) => {
        if (ci === 0) box(xr + 4, ty + 3.5, 9, 9, '#FFFFFF', '#333A44', 0.7);
        else if (ci === 2) { box(xr + 3, ty + 4.5, 7, 7, isBar ? '#8C99A8' : '#F5A524', '#222831', 0.4); text(v, xr + 13, ty + 4.5, 8, { bold: true, color: isBar ? '#333A44' : '#A15C07' }); }
        else text(v, xr + 4, ty + 4.5, 8, { color: '#333A44' });
        xr += cols[ci][1];
      });
      line(M, ty + 16, M + CW, ty + 16, '#D5DAE1', 0.4);
      ty += 16;
      return;
    }
    const it = row.it;
    const cells = ['', String(num.get(it.uid)), it.name, String(it.q), ftin(it.x), `${r1(it.y)}"`, `${r1(it.l)} × ${r1(it.w)}`, `${r1(it.q * it.ch)}"`, lbs(it.q * it.lb), ''];
    let x = M;
    cells.forEach((v, ci) => {
      if (ci === 0) box(x + 4, ty + 3.5, 9, 9, '#FFFFFF', '#333A44', 0.7);
      else if (ci === 2) { box(x + 3, ty + 4.5, 7, 7, it.color, '#222831', 0.4); text(fit(v, 8, false, cols[ci][1] - 16), x + 13, ty + 4.5, 8); }
      else text(v, x + 4, ty + 4.5, 8, { bold: ci === 1 });
      x += cols[ci][1];
    });
    line(M, ty + 16, M + CW, ty + 16, '#D5DAE1', 0.4);
    ty += 16;
  });
  if (ty > H - 130) tableHead();
  ty += 10;
  text(`Total: ${t.count} cases in ${rows.length} positions · ${lbs(t.weight)} lb of ${lbs(p.payload)} lb payload`, M, ty, 9, { bold: true, color: over ? '#C62828' : '#111418' });
  if (rs.length) {
    ty += 14;
    text(`Straps & load bars: ${loss.bars} load bar${loss.bars === 1 ? '' : 's'} (${r1(rset.barT)}" each) and ${loss.straps} strap${loss.straps === 1 ? '' : 's'} (${r1(rset.strapT)}" each) take ${ftin(loss.len)} of floor: ${r1(loss.sqft)} sq ft, ${r1(loss.cuft)} cu ft (${r1((loss.len / p.length) * 100)}% of the truck).`, M, ty, 8.5, { color: '#333A44' });
  }
  if (p.unplaced.length) {
    ty += 14;
    text(fit('Did not fit: ' + p.unplaced.map((u) => `${u.count} × ${u.name}`).join(', '), 9, true, CW), M, ty, 9, { bold: true, color: '#C62828' });
  }
  if (p.notes) {
    ty += 14;
    text(fit('Notes: ' + p.notes.replace(/\s+/g, ' '), 8.5, false, CW), M, ty, 8.5, { color: '#333A44' });
  }
  ty += 40;
  [['Packed by', M], ['Checked by', M + CW / 3], ['Driver', M + (2 * CW) / 3]].forEach(([label, x]) => {
    line(x as number, ty, (x as number) + CW / 3 - 20, ty, '#333A44', 0.7);
    text(`${label}  ·  date / time`, x as number, ty + 4, 7, { color: '#5B6573' });
  });

  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    text(`Page ${i + 1} of ${range.count}`, W - M, H - 16, 7, { color: '#8A97A6', align: 'right' });
  }
  doc.end();
  return done;
}
