import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { PLAN_LABELS, type Dict } from '../i18n/strings';
import { buildRoomCatalog, findIndoorRoute, resolveRoomQuery } from '../lib/routing';
import type { LangCode } from '../lib/storage';

export type FloorCellRaw = [
  string,
  number,
  number,
  number,
  number,
  string?,
  [number, number][]?,
  [number, number]?
];

export interface FloorPlanLayer {
  w: string;
  wb: string;
  s: string;
  l: string;
  col: [number, number][];
  ent: [number, number][][];
}

export interface FloorData {
  c: FloorCellRaw[];
  out?: [number, number][];
  plan?: FloorPlanLayer;
  gh?: unknown[];
  tx?: [number, number, string, number?, number?, number?][];
  bb: [number, number, number, number];
}

export interface RoomMeta {
  l?: string;
  k?: number;
  i?: string;
}

export interface FloorsBundle {
  buildings: Record<string, { floors: (number | string)[] }>;
  rooms: Record<string, RoomMeta>;
  floors: Record<string, Record<string, FloorData>>;
}

interface FloorPlanProps {
  bundle: FloorsBundle;
  building: string;
  floor: number;
  selectedRoom: string | null;
  lang: LangCode;
  t: Dict;
  onSelectFloor: (b: string, f: number, roomId: string | null) => void;
  onToast: (msg: string) => void;
}

export function FloorPlan({
  bundle,
  building,
  floor,
  selectedRoom,
  lang,
  t,
  onSelectFloor,
  onToast
}: FloorPlanProps) {
  const pl = PLAN_LABELS[lang] || PLAN_LABELS.ru;
  const trPlan = (s: string) => pl[s] || s;
  const [query, setQuery] = useState('');
  const [searchMsg, setSearchMsg] = useState('');
  const [routeOpen, setRouteOpen] = useState(false);
  const [fromQuery, setFromQuery] = useState('');
  const [toQuery, setToQuery] = useState('');
  const [activeSegIdx, setActiveSegIdx] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ sx: number; sy: number; px: number; py: number; moved: boolean } | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const bld = bundle.buildings[building] || bundle.buildings.b1;
  const floorData = bundle.floors[building]?.[String(floor)] || bundle.floors.b1['1'];
  const [bx, by, bw, bh] = floorData.bb;
  const pad = 28;

  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [building, floor]);

  const catalog = useMemo(() => buildRoomCatalog(bundle, trPlan), [bundle, lang]);
  const bNames = useMemo(
    () => ({ b1: t.building1, b3: t.building3 }),
    [t.building1, t.building3]
  );

  const fromEp = useMemo(
    () => resolveRoomQuery(catalog, fromQuery, building),
    [catalog, fromQuery, building]
  );
  const toEp = useMemo(
    () => resolveRoomQuery(catalog, toQuery, building),
    [catalog, toQuery, building]
  );

  const routeResult = useMemo(() => {
    if (!routeOpen || !fromEp || !toEp || fromEp.key === toEp.key) return null;
    return findIndoorRoute(bundle, fromEp, toEp, pl, bNames);
  }, [routeOpen, fromEp, toEp, bundle, pl, bNames]);

  // Переход к первому сегменту маршрута
  useEffect(() => {
    if (!routeResult || routeResult.segments.length === 0) return;
    setActiveSegIdx(0);
    const first = routeResult.segments[0];
    if (first.building !== building || first.floor !== floor) {
      onSelectFloor(first.building, first.floor, toEp?.building === first.building && toEp?.floor === first.floor ? toEp.id : null);
    }
  }, [routeResult?.from.key, routeResult?.to.key]);

  // Сегмент маршрута на текущем этаже
  const currentFloorSeg = useMemo(() => {
    if (!routeResult) return null;
    const exactSeg = routeResult.segments[activeSegIdx];
    if (exactSeg && exactSeg.building === building && exactSeg.floor === floor) {
      return exactSeg;
    }
    return routeResult.segments.find((s) => s.building === building && s.floor === floor) || null;
  }, [routeResult, activeSegIdx, building, floor]);

  const cells = useMemo(() => {
    return floorData.c.map((raw, i) => {
      const [tCell, x, y, w, h, v, p, lp] = raw;
      const isRoom =
        (tCell === 'r' || tCell === 'h' || tCell === 'w') &&
        !!v &&
        v !== 'Lecture hall';
      const id = isRoom ? v! : null;
      const meta = id ? bundle.rooms[id] : undefined;
      const rawLab = id ? meta?.l || id : tCell === 'w' ? 'WC' : null;
      return {
        i,
        t: tCell,
        x,
        y,
        w,
        h,
        p,
        id,
        lab: rawLab ? trPlan(rawLab) : null,
        meta,
        cx: lp ? lp[0] : x + w / 2,
        cy: lp ? lp[1] : y + h / 2
      };
    });
  }, [floorData, bundle.rooms, lang]);

  const handleSearch = (val: string) => {
    setQuery(val);
    const q = val.trim().toLowerCase();
    setSearchMsg('');
    if (!q) return;

    const matched = resolveRoomQuery(catalog, val, building);
    if (matched) {
      onSelectFloor(matched.building, matched.floor, matched.id === 'entrance-b1' ? null : matched.id);
      return;
    }

    const qNorm = q.replace(/^([13][1-8]\d\d)[абab]$/, '$1');
    const m = qNorm.match(/^([13])([1-8])(\d\d)$/);
    if (m) {
      const bk = `b${m[1]}`;
      const flNum = Number(m[2]);
      if (bundle.buildings[bk]?.floors.includes(flNum)) {
        onSelectFloor(bk, flNum, null);
        setSearchMsg(
          t.roomNotMarkedTpl
            .replace('{room}', q)
            .replace('{b}', m[1])
            .replace('{f}', String(flNum))
        );
      }
    }
  };

  const vbW = (bw + 2 * pad) / zoom;
  const vbH = (bh + 2 * pad) / zoom;
  const vbX = bx - pad + (bw + 2 * pad - vbW) / 2 - pan.x;
  const vbY = by - pad + (bh + 2 * pad - vbH) / 2 - pan.y;

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    dragRef.current = { sx: e.clientX, sy: e.clientY, px: pan.x, py: pan.y, moved: false };
  };
  const onPointerMove = (e: PointerEvent) => {
    const d = dragRef.current;
    const svg = svgRef.current;
    if (!d || !svg) return;
    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;
    if (!d.moved && Math.abs(dx) + Math.abs(dy) < 5) return;
    d.moved = true;
    const rect = svg.getBoundingClientRect();
    const scaleX = vbW / (rect.width || 340);
    const scaleY = vbH / (rect.height || 380);
    setPan({ x: d.px + dx * scaleX, y: d.py + dy * scaleY });
  };
  const onPointerUp = () => {
    dragRef.current = null;
  };

  const activeCell = selectedRoom ? cells.find((c) => c.id === selectedRoom) : null;
  const outPoints = floorData.out?.map((q) => q.join(',')).join(' ') || '';

  const floorNote =
    building === 'b1'
      ? floor === 1
        ? t.floorNote1
        : floor === 2 || floor === 3
          ? t.floorNote3
          : floor === 7
            ? t.floorNote7
            : floor === 8
              ? t.floorNote8
              : ''
      : '';

  const specialRoomDesc = (id: string | null, lab: string | null): string => {
    if (id === '1103') return pl.sector1103;
    if (id === '1132') return pl.keys1132;
    if (id === '1221') return pl.dean1221;
    if (id === '1401') return pl.imo1401;
    if (id === '1403') return pl.imo1403;
    if (id === '1404') return pl.imo1404;
    if (id === '1405') return pl.imo1405;
    if (id === '1701') return pl.dean1701;
    if (id === '1702') return pl.dean1702;
    if (id === '1709') return pl.dean1709;
    return t.roomInfoTpl.replace('{room}', lab || '').replace('{floor}', String(floor));
  };

  const isStartCell = (cellId: string | null) =>
    !!(routeResult && cellId && routeResult.from.building === building && routeResult.from.floor === floor && routeResult.from.id === cellId);
  const isEndCell = (cellId: string | null) =>
    !!(routeResult && cellId && routeResult.to.building === building && routeResult.to.floor === floor && routeResult.to.id === cellId);

  const markerR = Math.max(8, Math.min(18, vbW / 44));

  return (
    <div class="fp-box">
      <div class="row" style="align-items:center">
        <button
          type="button"
          class={`chip ${building === 'b1' ? 'on' : ''}`}
          onClick={() => onSelectFloor('b1', 1, null)}
        >
          {t.building1}
        </button>
        <button
          type="button"
          class={`chip ${building === 'b3' ? 'on' : ''}`}
          onClick={() => onSelectFloor('b3', 1, null)}
        >
          {t.building3}
        </button>
        <button
          type="button"
          class={`chip ${routeOpen ? 'on' : ''}`}
          style="margin-inline-start:auto"
          onClick={() => setRouteOpen((v) => !v)}
        >
          ⇄ {pl.rtBtn}
        </button>
      </div>

      {!routeOpen ? (
        <input
          class="input"
          type="search"
          value={query}
          placeholder={t.searchRoom}
          onInput={(e) => handleSearch((e.target as HTMLInputElement).value)}
        />
      ) : (
        <div class="box" style="gap:8px;padding:12px">
          <datalist id="kompasRoomsDatalist">
            {catalog.map((ep) => (
              <option
                key={ep.key}
                value={ep.label}
                label={`${bNames[ep.building as 'b1' | 'b3'] || ep.building} · ${t.floor} ${ep.floor}`}
              />
            ))}
          </datalist>
          <div class="rt-row">
            <span class="rt-dot a">A</span>
            <input
              class="input grow"
              type="search"
              list="kompasRoomsDatalist"
              value={fromQuery}
              placeholder={pl.rtFrom}
              onInput={(e) => setFromQuery((e.target as HTMLInputElement).value)}
            />
          </div>
          <div class="rt-row">
            <span class="rt-dot">B</span>
            <input
              class="input grow"
              type="search"
              list="kompasRoomsDatalist"
              value={toQuery}
              placeholder={pl.rtTo}
              onInput={(e) => setToQuery((e.target as HTMLInputElement).value)}
            />
          </div>
          <div class="chips">
            <button
              type="button"
              class="chip"
              onClick={() => {
                setFromQuery(toQuery);
                setToQuery(fromQuery);
              }}
            >
              ⇅ {pl.rtSwap}
            </button>
            {(fromQuery || toQuery) && (
              <button
                type="button"
                class="chip"
                onClick={() => {
                  setFromQuery('');
                  setToQuery('');
                }}
              >
                ✕ {pl.rtClear}
              </button>
            )}
          </div>
          {fromQuery.trim() && toQuery.trim() && (!fromEp || !toEp) && (
            <span class="small muted">{pl.rtNotFound}</span>
          )}
          {fromEp && toEp && fromEp.key === toEp.key && (
            <span class="small muted">{pl.rtSame}</span>
          )}
          {routeResult && routeResult.segments.length > 1 && (
            <div class="chips">
              {routeResult.segments.map((seg, idx) => {
                const segLbl = (pl.rtSegLabel || '{b} · fl. {f}')
                  .replace('{b}', seg.building === 'b1' ? `${pl.bShort} 1` : `${pl.bShort} 3`)
                  .replace('{f}', String(seg.floor));
                const isOn = idx === activeSegIdx && seg.building === building && seg.floor === floor;
                return (
                  <button
                    key={`${seg.building}-${seg.floor}-${idx}`}
                    type="button"
                    class={`chip ${isOn ? 'on' : ''}`}
                    onClick={() => {
                      setActiveSegIdx(idx);
                      onSelectFloor(seg.building, seg.floor, null);
                    }}
                  >
                    {idx + 1}. {segLbl}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      <div class="chips">
        {bld.floors.map((f) =>
          typeof f === 'number' ? (
            <button
              key={String(f)}
              type="button"
              class={`chip ${floor === f ? 'on' : ''}`}
              onClick={() => onSelectFloor(building, f, null)}
            >
              {t.floor} {f}
            </button>
          ) : (
            <button
              key={String(f)}
              type="button"
              class="chip dis"
              title={t.floorsClosed}
              onClick={() => onToast(t.floorsClosed)}
            >
              {t.floor} {f}
            </button>
          )
        )}
      </div>

      <div class="fp-wrap">
        <svg
          ref={svgRef}
          class="fp-svg"
          viewBox={`${vbX} ${vbY} ${vbW} ${vbH}`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          role="img"
          aria-label={`${t.floor} ${floor}`}
        >
          {floorData.plan ? (
            <>
              <defs>
                <clipPath id="fpClipPwa">
                  <polygon points={outPoints} />
                </clipPath>
              </defs>
              <polygon class="fp-c" points={outPoints} />
              <g clip-path="url(#fpClipPwa)">
                {cells.map((c) => {
                  const pts = c.p?.map((q) => q.join(',')).join(' ') || '';
                  const isSel = (!!c.id && c.id === selectedRoom) || isEndCell(c.id);
                  const isStart = isStartCell(c.id);
                  const cls =
                    c.t === 'l'
                      ? 'fp-c'
                      : `fp-r np${c.meta?.k ? ' key' : ''}${isStart ? ' rt-a' : ''}${isSel ? ' sel' : ''}`;
                  return (
                    <polygon
                      key={c.i}
                      class={cls}
                      points={pts}
                      style={c.id ? 'cursor:pointer' : undefined}
                      onClick={() => c.id && onSelectFloor(building, floor, c.id)}
                    />
                  );
                })}
                <path class="fp-w" d={floorData.plan.w} />
                <path class="fp-wb" d={floorData.plan.wb} />
                <path class="fp-sl" d={floorData.plan.s} />
                <path class="fp-sl" d={floorData.plan.l} />
                {floorData.plan.col.map(([x, y], idx) => (
                  <rect key={idx} class="fp-col" x={x - 1} y={y - 1} width="2" height="2" />
                ))}
              </g>
              <polygon class="fp-pb" points={outPoints} />
              {floorData.plan.ent.map((e, idx) => (
                <polyline
                  key={idx}
                  class="fp-ent"
                  points={e.map((q) => q.join(',')).join(' ')}
                />
              ))}
            </>
          ) : (
            <>
              <defs>
                <pattern id="fpStPwa" width="5" height="5" patternUnits="userSpaceOnUse">
                  <path d="M0 2.5H5" class="fp-stl" />
                </pattern>
                <pattern id="fpStVPwa" width="5" height="5" patternUnits="userSpaceOnUse">
                  <path d="M2.5 0V5" class="fp-stl" />
                </pattern>
              </defs>
              <g class="fp-ub">
                {floorData.out && <path d={`M${floorData.out.map((q) => q.join(' ')).join('L')}Z`} />}
                {cells
                  .filter((c) => c.t !== 'p' && c.t !== 'x')
                  .map((c) => (
                    <rect key={c.i} x={c.x} y={c.y} width={c.w} height={c.h} />
                  ))}
              </g>
              {cells
                .filter((c) => c.t === 'c')
                .map((c) => (
                  <rect key={c.i} class="fp-c" x={c.x} y={c.y} width={c.w} height={c.h} />
                ))}
              {(floorData.gh || []).map((g, idx) => {
                const arr = g as [string, number, number, number, number, string?];
                if (arr[0] !== 'r') return null;
                const [, gx, gy, gw, ghH, glbl] = arr;
                return (
                  <g key={`gh-${idx}`}>
                    <rect class="fp-gh" x={gx} y={gy} width={gw} height={ghH} />
                    {glbl && (
                      <text
                        class="fp-tx"
                        x={gx + gw / 2}
                        y={gy + ghH / 2}
                        transform={ghH > gw * 1.3 ? `rotate(-90 ${gx + gw / 2} ${gy + ghH / 2})` : undefined}
                        style={`font-size:${9.5 / Math.sqrt(zoom)}px`}
                      >
                        {trPlan(glbl)}
                      </text>
                    )}
                  </g>
                );
              })}
              {cells
                .filter((c) => c.t !== 'c' && c.t !== 'p')
                .map((c) => {
                  const isSel = (!!c.id && c.id === selectedRoom) || isEndCell(c.id);
                  const isStart = isStartCell(c.id);
                  if (c.t === 's') {
                    return (
                      <rect
                        key={c.i}
                        class="fp-s"
                        x={c.x}
                        y={c.y}
                        width={c.w}
                        height={c.h}
                        style={c.w > c.h * 1.15 ? 'fill:url(#fpStVPwa)' : undefined}
                      />
                    );
                  }
                  if (c.t === 'l') {
                    return (
                      <g key={c.i} class="fp-l">
                        <rect x={c.x} y={c.y} width={c.w} height={c.h} />
                        <path
                          d={`M${c.x} ${c.y}L${c.x + c.w} ${c.y + c.h}M${c.x + c.w} ${c.y}L${c.x} ${c.y + c.h}`}
                        />
                      </g>
                    );
                  }
                  if (c.t === 'v') {
                    return <rect key={c.i} class="fp-v" x={c.x} y={c.y} width={c.w} height={c.h} />;
                  }
                  let tiers = '';
                  if (c.t === 'h') {
                    for (let k = 1; k <= 6; k++) {
                      const ty = c.y + c.h * (0.08 + k * 0.06);
                      tiers += `M${c.x + c.w * 0.12} ${ty}H${c.x + c.w * 0.88}`;
                    }
                  }
                  return (
                    <g key={c.i}>
                      <rect
                        class={`fp-r${c.meta?.k ? ' key' : ''}${isStart ? ' rt-a' : ''}${isSel ? ' sel' : ''}`}
                        x={c.x}
                        y={c.y}
                        width={c.w}
                        height={c.h}
                        style={c.id ? 'cursor:pointer' : undefined}
                        onClick={() => c.id && onSelectFloor(building, floor, c.id)}
                      />
                      {tiers && <path class="fp-hr" d={tiers} />}
                    </g>
                  );
                })}
            </>
          )}

          {/* Маршрут на текущем этаже */}
          {currentFloorSeg && currentFloorSeg.points.length >= 2 && (() => {
            const dPath = `M${currentFloorSeg.points.map((q) => `${q[0]} ${q[1]}`).join('L')}`;
            const [sx, sy] = currentFloorSeg.startPoint;
            const [ex, ey] = currentFloorSeg.endPoint;
            const startTxt = currentFloorSeg.startKind === 'start' ? 'A' : '↕';
            const endTxt = currentFloorSeg.endKind === 'end' ? 'B' : '↕';
            return (
              <g>
                <path class="fp-rt h" d={dPath} />
                <path class="fp-rt l" d={dPath} />
                <circle class="fp-mk-a" cx={sx} cy={sy} r={markerR} />
                <text
                  class="fp-t on"
                  x={sx}
                  y={sy}
                  style={`font-size:${markerR * 1.05}px`}
                >
                  {startTxt}
                </text>
                <circle class="fp-mk-b" cx={ex} cy={ey} r={markerR} />
                <text
                  class="fp-t on"
                  x={ex}
                  y={ey}
                  style={`font-size:${markerR * 1.05}px`}
                >
                  {endTxt}
                </text>
              </g>
            );
          })()}

          {cells.map((c) => {
            if (!c.lab) return null;
            const isSel = (!!c.id && c.id === selectedRoom) || isEndCell(c.id);
            const fs = Math.max(7, Math.min(13, (c.t === 'h' ? 12.5 : c.id ? 10.8 : 9.8) / Math.sqrt(zoom)));
            const estW = c.lab.length * fs * 0.58 + 4;
            const rot = c.w < estW && c.h >= estW;
            const maxDim = Math.max(c.w, c.h);
            const minDim = Math.min(c.w, c.h);
            if (!isSel && !isStartCell(c.id) && (minDim * zoom < 10 || (maxDim * zoom < estW && c.lab.length > 4))) {
              return null;
            }
            return (
              <text
                key={`t-${c.i}`}
                class={`fp-t${isSel ? ' on' : c.meta?.k ? ' k' : ''}`}
                x={c.cx}
                y={c.cy}
                transform={rot ? `rotate(-90 ${c.cx} ${c.cy})` : undefined}
                style={`font-size:${fs}px`}
              >
                {c.lab}
              </text>
            );
          })}

          {(floorData.tx || []).map(([x, y, txt, rot, dx, dy], idx) => {
            const lx = x + (dx || 0);
            const ly = y + (dy || 0);
            const isAb = txt === 'а' || txt === 'б';
            const isDean =
              txt.startsWith('Деканат') ||
              txt.startsWith('Чикунов') ||
              txt.startsWith('Визовый') ||
              txt.startsWith('Директор') ||
              txt.startsWith('Сектор') ||
              txt === 'Ключи' ||
              txt === 'ИМО';
            const baseFs = isAb ? 7.8 : isDean ? 9.4 : 10;
            return (
              <text
                key={`tx-${idx}`}
                class={`fp-tx${isDean ? ' dean' : isAb ? ' ab' : ''}`}
                x={lx}
                y={ly}
                transform={rot ? `rotate(${rot} ${lx} ${ly})` : undefined}
                style={`font-size:${baseFs / Math.sqrt(zoom)}px`}
              >
                {trPlan(txt)}
              </text>
            );
          })}
        </svg>

        <div class="fp-zoom">
          <button type="button" aria-label="+" onClick={() => setZoom((z) => Math.min(4, z * 1.4))}>
            +
          </button>
          <button type="button" aria-label="-" onClick={() => setZoom((z) => Math.max(0.8, z / 1.4))}>
            −
          </button>
          <button
            type="button"
            aria-label="Reset"
            onClick={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
            }}
          >
            ⤢
          </button>
        </div>
      </div>

      {floorNote && <p class="small muted">{floorNote}</p>}

      {routeResult && (
        <div class="box">
          <b>
            {pl.rtTitle}: {routeResult.from.label} → {routeResult.to.label}
          </b>
          <ol class="rt-steps">
            {routeResult.steps.map((st, idx) => (
              <li key={idx}>{st}</li>
            ))}
          </ol>
        </div>
      )}

      {activeCell && (
        <div class="box">
          <b>{activeCell.lab}</b>
          <span class="small">{specialRoomDesc(activeCell.id, activeCell.lab)}</span>
          {activeCell.id && (
            <div class="row" style="margin-top:4px">
              <button
                type="button"
                class="btn ghost"
                onClick={() => {
                  setRouteOpen(true);
                  setFromQuery(activeCell.lab || activeCell.id || '');
                }}
              >
                {pl.rtFromHere}
              </button>
              <button
                type="button"
                class="btn"
                onClick={() => {
                  setRouteOpen(true);
                  setToQuery(activeCell.lab || activeCell.id || '');
                }}
              >
                {pl.rtToHere}
              </button>
            </div>
          )}
        </div>
      )}
      {searchMsg && <div class="box small">{searchMsg}</div>}
    </div>
  );
}
