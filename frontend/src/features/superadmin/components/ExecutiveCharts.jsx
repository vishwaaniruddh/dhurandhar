import React from 'react';

export function SparklineSvg({ points = [12, 18, 15, 24, 21, 30, 36], color = '#2563EB', height = 28 }) {
  const width = 92;
  const max = Math.max(...points, 1);
  const min = Math.min(...points, 0);
  const span = Math.max(max - min, 1);

  const coords = points.map((p, idx) => {
    const x = (idx / Math.max(points.length - 1, 1)) * width;
    const y = height - 4 - ((p - min) / span) * (height - 8);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const linePath = `M ${coords.join(' L ')}`;
  const areaPath = `M 0,${height} L ${coords.join(' L ')} L ${width},${height} Z`;
  const gradId = `spark-${color.replace('#', '')}`;

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="overflow-visible shrink-0" aria-hidden="true">
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.24" />
          <stop offset="100%" stopColor={color} stopOpacity="0.0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${gradId})`} />
      <path d={linePath} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function RadialRing({ percent = 75, size = 44, stroke = 4, color = '#2563EB', track = '#E2E8F0', label = '' }) {
  const radius = (size - stroke) / 2;
  const circ = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, Number(percent) || 0));
  const offset = circ - (clamped / 100) * circ;

  return (
    <div className="relative inline-flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={track} strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeDasharray={circ}
          strokeDashoffset={offset}
          strokeLinecap="round"
        />
      </svg>
      <span className="absolute text-[10px] font-bold text-slate-900 tabular-nums">
        {label || `${Math.round(clamped)}%`}
      </span>
    </div>
  );
}

export function GrowthAreaChart({ series = [], labels = [] }) {
  const width = 560;
  const height = 180;
  const data = series.length > 1 ? series : [28, 36, 33, 48, 54, 62, 74, 88];
  const max = Math.max(...data, 1);

  const pts = data.map((v, i) => {
    const x = 12 + (i / Math.max(data.length - 1, 1)) * (width - 24);
    const y = height - 24 - (v / max) * (height - 44);
    return { x, y, v };
  });

  const line = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const area = `${line} L ${pts[pts.length - 1].x.toFixed(1)} ${height - 20} L ${pts[0].x.toFixed(1)} ${height - 20} Z`;

  return (
    <div className="w-full">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-44 overflow-visible">
        <defs>
          <linearGradient id="obsidianAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#3B82F6" stopOpacity="0.4" />
            <stop offset="100%" stopColor="#3B82F6" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map((r) => (
          <line
            key={r}
            x1="12"
            x2={width - 12}
            y1={20 + r * (height - 44)}
            y2={20 + r * (height - 44)}
            stroke="rgba(148,163,184,0.14)"
            strokeDasharray="4 4"
          />
        ))}
        <path d={area} fill="url(#obsidianAreaGrad)" />
        <path d={line} fill="none" stroke="#60A5FA" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        {pts.map((p, idx) => (
          <circle
            key={idx}
            cx={p.x}
            cy={p.y}
            r={idx === pts.length - 1 ? 4.5 : 3}
            fill={idx === pts.length - 1 ? '#3B82F6' : '#0A0F1C'}
            stroke="#93C5FD"
            strokeWidth="2"
          />
        ))}
      </svg>
      {labels.length > 0 && (
        <div className="flex items-center justify-between text-[10.5px] text-slate-400 px-2 mt-1">
          {labels.map((lbl, i) => (
            <span key={i}>{lbl}</span>
          ))}
        </div>
      )}
    </div>
  );
}

export function DonutSegments({ segments = [], totalLabel = '100%' }) {
  const size = 132;
  const stroke = 16;
  const radius = (size - stroke) / 2;
  const circ = 2 * Math.PI * radius;
  const total = Math.max(segments.reduce((acc, s) => acc + (Number(s.value) || 0), 0), 1);

  let cumulative = 0;

  return (
    <div className="relative inline-flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="#F1F5F9" strokeWidth={stroke} />
        {segments.map((seg, idx) => {
          const pct = (Number(seg.value) || 0) / total;
          const dash = pct * circ;
          const dashOffset = -cumulative * circ;
          cumulative += pct;
          return (
            <circle
              key={idx}
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke={seg.color}
              strokeWidth={stroke}
              strokeDasharray={`${dash} ${circ - dash}`}
              strokeDashoffset={dashOffset}
            />
          );
        })}
      </svg>
      <div className="absolute text-center">
        <div className="font-headline font-extrabold text-base text-slate-900 tabular-nums leading-none">
          {totalLabel}
        </div>
        <div className="text-[10px] font-medium text-slate-500 mt-0.5">Active</div>
      </div>
    </div>
  );
}
