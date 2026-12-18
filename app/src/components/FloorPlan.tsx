import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { PLAN_LABELS, type Dict } from '../i18n/strings';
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
  notes: Record<string, Record<string, string>>;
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

    const qNorm = q.replace(/^([13][1-8]\d\d)[абab]$/, '$1');
    for (const [bk, fls] of Object.entries(bundle.floors)) {
      for (const [fKey, fl] of Object.entries(fls)) {
        for (const raw of fl.c) {
          const [tCell, , , , , v] = raw;
          if ((tCell !== 'r' && tCell !== 'h') || !v || v === 'Lecture hall') continue;
          const meta = bundle.rooms[v] || {};
          const rawLab = meta.l || v;
          const locLab = trPlan(rawLab).toLowerCase();
          if (
            rawLab.toLowerCase().includes(q) ||
            rawLab.toLowerCase() === qNorm ||
            locLab.includes(q) ||
            (meta.i || '').toLowerCase().includes(q)
          ) {
            onSelectFloor(bk, Number(fKey), v);
            return;
          }
        }
      }
    }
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

  return (
    <div class="fp-box">
      <div class="row">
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
      </div>

      <input
        class="input"
        type="search"
        value={query}
        placeholder={t.searchRoom}
        onInput={(e) => handleSearch((e.target as HTMLInputElement).value)}
      />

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
                  const isSel = !!c.id && c.id === selectedRoom;
                  const cls =
                    c.t === 'l'
                      ? 'fp-c'
                      : `fp-r np${c.meta?.k ? ' key' : ''}${isSel ? ' sel' : ''}`;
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
                  const isSel = !!c.id && c.id === selectedRoom;
                  if (c.t === 's') {
                    return <rect key={c.i} class="fp-s" x={c.x} y={c.y} width={c.w} height={c.h} />;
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
                      const tx = c.x + c.w * (0.05 + k * 0.06);
                      tiers += `M${tx} ${c.y + c.h * 0.12}V${c.y + c.h * 0.88}`;
                    }
                  }
                  return (
                    <g key={c.i}>
                      <rect
                        class={`fp-r${c.meta?.k ? ' key' : ''}${isSel ? ' sel' : ''}`}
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

          {cells.map((c) => {
            if (!c.lab) return null;
            const isSel = !!c.id && c.id === selectedRoom;
            const fs = Math.max(7, Math.min(13, (c.t === 'h' ? 12.5 : c.id ? 10.8 : 9.8) / Math.sqrt(zoom)));
            const estW = c.lab.length * fs * 0.58 + 4;
            const rot = c.w < estW && c.h >= estW;
            const maxDim = Math.max(c.w, c.h);
            const minDim = Math.min(c.w, c.h);
            if (!isSel && (minDim * zoom < 10 || (maxDim * zoom < estW && c.lab.length > 4))) return null;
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
            const isDean = txt.startsWith('Деканат') || txt.startsWith('Чикунов');
            const baseFs = isAb ? 7.8 : isDean ? 9.6 : 10;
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

      {activeCell && (
        <div class="box">
          <b>{activeCell.lab}</b>
          <span class="small">
            {activeCell.id === '1221'
              ? pl.dean1221
              : activeCell.id === '1701'
                ? pl.dean1701
                : activeCell.id === '1702'
                  ? pl.dean1702
                  : activeCell.id === '1709'
                    ? pl.dean1709
                    : t.roomInfoTpl.replace('{room}', activeCell.lab || '').replace('{floor}', String(floor))}
          </span>
        </div>
      )}
      {searchMsg && <div class="box small">{searchMsg}</div>}
    </div>
  );
}
