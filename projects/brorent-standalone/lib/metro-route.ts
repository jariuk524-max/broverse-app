/**
 * Маршрут по метро: граф станций из GeoJSON (/api/map/metro/<city>),
 * Дейкстра с пересадками. Рисуются только линии, которые реально проходят.
 */

export type LonLat = [number, number]; // [lng, lat]

export type MetroRouteEdge = {
  geometry: LonLat[];
  color: string;
  kind: 'metro' | 'walk';
  lineName?: string;
};

export type MetroRouteResult = {
  edges: MetroRouteEdge[];
  transfers: number;
  durationSec: number;
};

const WALK_SPEED = 1.4; // м/с
const METRO_SPEED = 9; // м/с средняя по участку
const STATION_DWELL = 28; // сек остановка
const TRANSFER_PENALTY = 150; // сек на пересадку
const STATION_SNAP_M = 80; // станция «на» линии
const TRANSFER_LINK_M = 130; // пересадочный переход между точками

function haversineM(a: LonLat, b: LonLat): number {
  const R = 6371000;
  const lon1 = (a[0] * Math.PI) / 180;
  const lat1 = (a[1] * Math.PI) / 180;
  const lon2 = (b[0] * Math.PI) / 180;
  const lat2 = (b[1] * Math.PI) / 180;
  const dlon = lon2 - lon1;
  const dlat = lat2 - lat1;
  const h =
    Math.sin(dlat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dlon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Проекция точки на отрезок в метрах (локальная проекция) */
function projectOnSegment(
  p: LonLat,
  a: LonLat,
  b: LonLat
): { dist: number; t: number } {
  const lat0 = ((a[1] + b[1]) / 2 * Math.PI) / 180;
  const kx = 111320 * Math.cos(lat0);
  const ky = 110540;
  const ax = a[0] * kx;
  const ay = a[1] * ky;
  const bx = b[0] * kx;
  const by = b[1] * ky;
  const px = p[0] * kx;
  const py = p[1] * ky;
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return { dist: Math.hypot(px - ax, py - ay), t: 0 };
  let t = ((px - ax) * dx + (py - ay) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const qx = ax + t * dx;
  const qy = ay + t * dy;
  return { dist: Math.hypot(px - qx, py - qy), t };
}

/** Ближайшая точка на полилинии → { dist, t (0..1 по длине), segIndex } */
function projectOnLine(
  line: LonLat[],
  point: LonLat
): { dist: number; t: number; segIndex: number } {
  let total = 0;
  const segLens: number[] = [];
  for (let i = 0; i + 1 < line.length; i++) {
    const d = haversineM(line[i], line[i + 1]);
    segLens.push(d);
    total += d;
  }
  if (total === 0) return { dist: haversineM(line[0], point), t: 0, segIndex: 0 };

  let best = { dist: Infinity, t: 0, segIndex: 0 };
  let acc = 0;
  for (let i = 0; i < segLens.length; i++) {
    const { dist, t } = projectOnSegment(point, line[i], line[i + 1]);
    const along = (acc + t * segLens[i]) / total;
    if (dist < best.dist) best = { dist, t: along, segIndex: i };
    acc += segLens[i];
  }
  return best;
}

/** Кусок полилинии между долями t0..t1 (0..1 по общей длине) */
function sliceLine(line: LonLat[], t0: number, t1: number): LonLat[] {
  if (t1 < t0) [t0, t1] = [t1, t0];
  const segLens: number[] = [];
  let total = 0;
  for (let i = 0; i + 1 < line.length; i++) {
    const d = haversineM(line[i], line[i + 1]);
    segLens.push(d);
    total += d;
  }
  if (total === 0 || t1 - t0 < 1e-9) return [line[0], line[line.length - 1]];

  const d0 = t0 * total;
  const d1 = t1 * total;
  const out: LonLat[] = [];
  let acc = 0;
  const at = (frac: number): LonLat => {
    const target = frac * total;
    let a = 0;
    let acc2 = 0;
    for (let i = 0; i < segLens.length; i++) {
      if (acc2 + segLens[i] >= target || i === segLens.length - 1) {
        a = segLens[i] === 0 ? 0 : (target - acc2) / segLens[i];
        a = Math.max(0, Math.min(1, a));
        const p0 = line[i];
        const p1 = line[i + 1];
        return [p0[0] + (p1[0] - p0[0]) * a, p0[1] + (p1[1] - p0[1]) * a];
      }
      acc2 += segLens[i];
    }
    return line[line.length - 1];
  };

  out.push(at(t0));
  for (let i = 0; i < line.length; i++) {
    const s = acc;
    const e = acc + (i < segLens.length ? segLens[i] : 0);
    if (e > d0 && s < d1 && i + 1 < line.length) {
      // внутренняя вершина внутри интервала
      if (s > d0 && s < d1) out.push(line[i + 1]);
    }
    if (i < segLens.length) acc = e;
  }
  out.push(at(t1));
  // выкинуть дубликаты подряд
  return out.filter((p, i, arr) => i === 0 || haversineM(p, arr[i - 1]) > 0.5);
}

type StationNode = { id: number; name: string; coords: LonLat };
type GraphEdge = {
  from: number;
  to: number;
  weight: number;
  color: string;
  geometry: LonLat[];
  kind: 'metro' | 'walk';
  lineName: string;
};

type ParsedMetro = {
  stations: StationNode[];
  /** Сегменты, склеенные в непрерывные полилинии по названию линии */
  lines: { name: string; color: string; coords: LonLat[] }[];
};

const parseCache = new WeakMap<object, ParsedMetro>();
const edgesCache = new WeakMap<ParsedMetro, GraphEdge[]>();

const CHAIN_M = 40; // допуск стыковки концов сегментов одной линии

/** Стыкуем короткие LineString-сегменты одной линии в длинные полилинии */
function chainSegments(
  segs: { name: string; color: string; coords: LonLat[] }[]
): { name: string; color: string; coords: LonLat[] }[] {
  const remaining = segs.filter((s) => s.coords.length >= 2).map((s) => ({ ...s }));
  const out: { name: string; color: string; coords: LonLat[] }[] = [];
  while (remaining.length) {
    const cur = remaining.pop()!;
    let grew = true;
    while (grew) {
      grew = false;
      for (let i = 0; i < remaining.length; i++) {
        const cand = remaining[i];
        const a = cur.coords[0];
        const b = cur.coords[cur.coords.length - 1];
        const c = cand.coords[0];
        const d = cand.coords[cand.coords.length - 1];
        const dc0 = haversineM(b, c);
        const dc1 = haversineM(b, d);
        const da0 = haversineM(a, c);
        const da1 = haversineM(a, d);
        const best = Math.min(dc0, dc1, da0, da1);
        if (best > CHAIN_M) continue;
        if (best === dc0) cur.coords = cur.coords.concat(cand.coords.slice(1));
        else if (best === dc1) cur.coords = cur.coords.concat([...cand.coords].reverse().slice(1));
        else if (best === da0) cur.coords = cand.coords.concat(cur.coords.slice(1));
        else cur.coords = [...cand.coords].reverse().concat(cur.coords.slice(1));
        remaining.splice(i, 1);
        grew = true;
        break;
      }
    }
    out.push(cur);
  }
  return out;
}

function parseMetro(data: GeoJSON.FeatureCollection): ParsedMetro {
  const cached = parseCache.get(data as unknown as object);
  if (cached) return cached;

  const stations: StationNode[] = [];
  const rawSegs: { name: string; color: string; coords: LonLat[] }[] = [];

  for (const f of data.features) {
    const kind = f.properties?.kind;
    if (kind === 'station' && f.geometry?.type === 'Point') {
      const coords = f.geometry.coordinates as LonLat;
      stations.push({
        id: stations.length,
        name: String(f.properties?.name || ''),
        coords: [coords[0], coords[1]],
      });
    } else if (kind === 'line' && f.geometry?.type === 'LineString') {
      rawSegs.push({
        name: String(f.properties?.name || f.properties?.ref || ''),
        color: String(f.properties?.color || '#8E8E93'),
        coords: (f.geometry.coordinates as LonLat[]).map((c) => [c[0], c[1]]),
      });
    }
  }

  // Стыкуем сегменты отдельно по каждой линии
  const byName = new Map<string, { name: string; color: string; coords: LonLat[] }[]>();
  for (const s of rawSegs) {
    const list = byName.get(s.name) || [];
    list.push(s);
    byName.set(s.name, list);
  }
  const lines: ParsedMetro['lines'] = [];
  for (const list of byName.values()) {
    lines.push(...chainSegments(list));
  }

  const parsed: ParsedMetro = { stations, lines };
  parseCache.set(data as unknown as object, parsed);
  return parsed;
}

function buildEdges(parsed: ParsedMetro): GraphEdge[] {
  const cached = edgesCache.get(parsed);
  if (cached) return cached;

  const { stations, lines } = parsed;
  const edges: GraphEdge[] = [];

  // Рёбра вдоль склеенных линий: станции на полилинии, упорядоченные по t
  for (const line of lines) {
    if (line.coords.length < 2) continue;
    const onLine: { id: number; t: number }[] = [];
    for (const st of stations) {
      const proj = projectOnLine(line.coords, st.coords);
      if (proj.dist <= STATION_SNAP_M) onLine.push({ id: st.id, t: proj.t });
    }
    onLine.sort((a, b) => a.t - b.t);
    // дедуп по t (одна станция на разных кусках линии)
    const dedup: typeof onLine = [];
    for (const s of onLine) {
      if (dedup.length && dedup[dedup.length - 1].id === s.id) continue;
      dedup.push(s);
    }
    for (let i = 0; i + 1 < dedup.length; i++) {
      const a = dedup[i];
      const b = dedup[i + 1];
      if (a.id === b.id) continue;
      const geometry = sliceLine(line.coords, a.t, b.t);
      if (geometry.length < 2) continue;
      let dist = 0;
      for (let k = 0; k + 1 < geometry.length; k++) {
        dist += haversineM(geometry[k], geometry[k + 1]);
      }
      if (dist < 1) continue;
      edges.push({
        from: a.id,
        to: b.id,
        weight: dist / METRO_SPEED + STATION_DWELL,
        color: line.color,
        geometry,
        kind: 'metro',
        lineName: line.name,
      });
    }
  }

  // Пересадки: одно название или близкие точки
  for (let i = 0; i < stations.length; i++) {
    for (let j = i + 1; j < stations.length; j++) {
      const d = haversineM(stations[i].coords, stations[j].coords);
      const sameName =
        stations[i].name !== '' && stations[i].name === stations[j].name;
      if (sameName || d <= TRANSFER_LINK_M) {
        edges.push({
          from: i,
          to: j,
          weight: (sameName ? 0 : d / WALK_SPEED) + TRANSFER_PENALTY,
          color: '#8E8E93',
          geometry: [stations[i].coords, stations[j].coords],
          kind: 'walk',
          lineName: 'пересадка',
        });
      }
    }
  }

  edgesCache.set(parsed, edges);
  return edges;
}

function nearestStations(
  stations: StationNode[],
  point: LonLat,
  k: number
): { id: number; dist: number }[] {
  return stations
    .map((s) => ({ id: s.id, dist: haversineM(s.coords, point) }))
    .sort((a, b) => a.dist - b.dist)
    .slice(0, k);
}

/**
 * Маршрут от `from` до `to` (оба [lng, lat]).
 * Возвращает рёбра для отрисовки или null, если метро недоступно.
 */
export function buildMetroRoute(
  data: GeoJSON.FeatureCollection,
  from: LonLat,
  to: LonLat
): MetroRouteResult | null {
  const parsed = parseMetro(data);
  if (parsed.stations.length === 0) return null;

  const fromNear = nearestStations(parsed.stations, from, 3);
  const toNear = nearestStations(parsed.stations, to, 3);
  if (!fromNear.length || !toNear.length) return null;

  const baseEdges = buildEdges(parsed);
  const n = parsed.stations.length;
  const START = n;
  const END = n + 1;
  const nodeCount = n + 2;

  // Виртуальные узлы: от точки мастера / до адреса — пешком до станции
  const edges: GraphEdge[] = [...baseEdges];
  for (const { id, dist } of fromNear) {
    if (dist > 2500) continue;
    edges.push({
      from: START,
      to: id,
      weight: dist / WALK_SPEED,
      color: '#8E8E93',
      geometry: [from, parsed.stations[id].coords],
      kind: 'walk',
      lineName: 'пешком',
    });
  }
  for (const { id, dist } of toNear) {
    if (dist > 2500) continue;
    edges.push({
      from: id,
      to: END,
      weight: dist / WALK_SPEED,
      color: '#8E8E93',
      geometry: [parsed.stations[id].coords, to],
      kind: 'walk',
      lineName: 'пешком',
    });
  }

  // Список смежности + Дейкстра
  // Метро и пересадки — двусторонние; пешком от/до точки — только вглубь графа
  const adj2: { to: number; ei: number }[][] = Array.from(
    { length: nodeCount },
    () => []
  );
  edges.forEach((e, ei) => {
    adj2[e.from].push({ to: e.to, ei });
    const bidir =
      e.kind === 'metro' ||
      (e.kind === 'walk' && e.from !== START && e.to !== END);
    if (bidir) adj2[e.to].push({ to: e.from, ei });
  });

  const distArr = new Array(nodeCount).fill(Infinity);
  const prev = new Array<{ node: number; ei: number } | null>(nodeCount).fill(null);
  distArr[START] = 0;

  // Простой бинарная-куча не нужна — n~300, оптимизируем позже при need
  const visited = new Array(nodeCount).fill(false);
  for (;;) {
    let u = -1;
    let bestD = Infinity;
    for (let i = 0; i < nodeCount; i++) {
      if (!visited[i] && distArr[i] < bestD) {
        bestD = distArr[i];
        u = i;
      }
    }
    if (u === -1 || u === END) break;
    visited[u] = true;
    for (const { to, ei } of adj2[u]) {
      const nd = distArr[u] + edges[ei].weight;
      if (nd < distArr[to]) {
        distArr[to] = nd;
        prev[to] = { node: u, ei };
      }
    }
  }

  if (!Number.isFinite(distArr[END])) {
    // запасная прямая
    return {
      edges: [
        {
          geometry: [from, to],
          color: '#8E8E93',
          kind: 'walk',
          lineName: 'напрямую',
        },
      ],
      transfers: 0,
      durationSec: haversineM(from, to) / WALK_SPEED,
    };
  }

  const pathEdges: MetroRouteEdge[] = [];
  let cur = END;
  let transfers = 0;
  let lastLine: string | null = null;
  const guard = nodeCount + 5;
  let steps = 0;
  while (cur !== START && steps++ < guard) {
    const p = prev[cur];
    if (!p) break;
    const e = edges[p.ei];
    if (e.kind === 'metro') {
      if (lastLine !== null && e.lineName !== lastLine) transfers++;
      lastLine = e.lineName;
    } else if (e.lineName === 'пересадка') {
      transfers++;
      lastLine = null;
    } else {
      lastLine = null;
    }
    pathEdges.push({
      geometry: e.geometry,
      color: e.color,
      kind: e.kind,
      lineName: e.lineName,
    });
    cur = p.node;
  }
  pathEdges.reverse();

  return {
    edges: pathEdges,
    transfers: Math.max(0, transfers),
    durationSec: distArr[END],
  };
}
