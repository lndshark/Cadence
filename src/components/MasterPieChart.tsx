import React, { useState } from 'react';
import { formatCurrency } from '../utils/formatters';

interface PieChartItem {
  name: string;
  value: number;
  percent: number;
}

interface MasterPieChartProps {
  data: PieChartItem[];
  colors: string[];
}

export const MasterPieChart: React.FC<MasterPieChartProps> = ({ data, colors }) => {
  const [hovered, setHovered] = useState<PieChartItem | null>(null);

  const hasData = Boolean(data && data.length > 0);
  const r = 25;
  const circumference = 2 * Math.PI * r;
  let currentOffset = 0;

  return (
    <div className="relative w-32 h-32 overflow-visible flex items-center justify-center shrink-0">
      {!hasData ? (
        <div className="w-32 h-32 rounded-full bg-slate-50 border border-slate-200 flex items-center justify-center text-xs text-slate-400 shadow-inner">
          No Data
        </div>
      ) : (
        <>
          <svg
            viewBox="0 0 100 100"
            className="w-full h-full rounded-full transform -rotate-90 drop-shadow-md"
          >
            {data.map((item, i) => {
              const dash = (item.percent / 100) * circumference;
              const gap = circumference - dash;
              const offset = circumference - currentOffset;
              currentOffset += dash;

              return (
                <circle
                  key={item.name}
                  cx="50"
                  cy="50"
                  r={r}
                  fill="transparent"
                  stroke={colors[i % colors.length]}
                  strokeWidth="50"
                  strokeDasharray={`${dash} ${gap}`}
                  strokeDashoffset={offset}
                  onMouseEnter={() => setHovered(item)}
                  onMouseLeave={() => setHovered(null)}
                  className="transition-all duration-200 hover:opacity-85 cursor-pointer origin-center hover:scale-[1.03]"
                />
              );
            })}
          </svg>
          {hovered && (
            <div className="absolute z-50 bg-slate-900 text-white text-xs p-2.5 rounded-lg shadow-xl pointer-events-none -top-2 left-1/2 -translate-x-1/2 -translate-y-full whitespace-nowrap animate-in fade-in zoom-in-95">
              <div className="font-bold mb-0.5">{hovered.name}</div>
              <div className="text-slate-300">
                {formatCurrency(hovered.value)} ({hovered.percent.toFixed(1)}%)
              </div>
              <div className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-2 h-2 bg-slate-900 rotate-45"></div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
