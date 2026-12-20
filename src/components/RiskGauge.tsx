import React from 'react';
import type { Language, RiskLevel } from '../types/flood';
import { formatRiskLevel } from '../lib/i18n';

interface RiskGaugeProps {
  score: number;
  level: RiskLevel;
  language: Language;
  size?: number;
}

export const RiskGauge: React.FC<RiskGaugeProps> = ({ score, level, language, size = 168 }) => {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const strokeWidth = 12;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (clamped / 100) * circumference;

  const strokeColor =
    level === 'HIGH' ? '#ef4444' : level === 'MEDIUM' ? '#f59e0b' : '#14b8a6';
  const textColor =
    level === 'HIGH'
      ? 'text-red-400'
      : level === 'MEDIUM'
        ? 'text-amber-400'
        : 'text-teal-400';

  return (
    <div
      className="relative flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
      aria-label={`Flood risk score ${clamped} out of 100, ${formatRiskLevel(level, language)}`}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="rgba(148,163,184,0.16)"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className="transition-[stroke-dashoffset] duration-700 ease-out"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="font-mono text-4xl font-semibold tracking-tight text-white tabular-nums">
          {clamped}
        </span>
        <span className={`mt-0.5 text-[11px] font-bold tracking-wider ${textColor}`}>
          {formatRiskLevel(level, language)}
        </span>
      </div>
    </div>
  );
};
