"use client";

import type { ReactElement } from "react";
import {
  CartesianGrid,
  LabelList,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { oneDecimal, shortDay } from "./format";

// Chart colours are the design tokens of burhan.css, written out because SVG attributes
// cannot read CSS variables: one periwinkle data series, a dashed grey baseline, faint gridlines.
const SERIES = "#5b6ad0";
const GRID = "#eeecf2";
const BASELINE = "#b4b2c0";
const INK = "#121214";
const FAINT = "#55565f";

const STEPS = [1, 2, 3, 5, 6, 10, 12, 15, 20, 25, 30, 50, 100];

// Three to five gridlines, on round numbers.
function axisTicks(max: number): number[] {
  const padded = Math.max(1, max * 1.05);
  for (const step of STEPS) {
    const count = Math.ceil(padded / step);
    if (count >= 3 && count <= 4) {
      return Array.from({ length: count + 1 }, (_, index) => index * step);
    }
  }
  const step = Math.ceil(padded / 4);
  return [0, step, step * 2, step * 3, step * 4];
}

interface PointLabelProps {
  x?: number | string;
  y?: number | string;
  value?: number | string | null;
  index?: number;
}

export function TrendChart({
  trend,
  baselineHours,
  targetHours,
  baselineLabel,
  targetLabel,
  seriesLabel,
  ariaLabel,
}: {
  trend: Array<{ period: string; median_hours: number | null }>;
  baselineHours: number;
  targetHours: number;
  baselineLabel: string;
  targetLabel: string;
  seriesLabel: string;
  ariaLabel: string;
}) {
  const data = trend.map((point) => ({
    // Periods are Dubai dates; noon keeps the day stable in any browser time zone.
    week: shortDay(`${point.period}T12:00:00+04:00`),
    hours: point.median_hours,
  }));
  const values = data.flatMap((point) => (point.hours === null ? [] : [point.hours]));
  const ticks = axisTicks(Math.max(baselineHours, ...values));
  const top = ticks[ticks.length - 1];
  const firstIndex = data.findIndex((point) => point.hours !== null);
  const lastIndex = data.length - 1 - [...data].reverse().findIndex((point) => point.hours !== null);

  // Only the first and the last point carry a value label, like the design.
  const pointLabel = ({ x, y, value, index }: PointLabelProps): ReactElement | null => {
    if (value === null || value === undefined) return null;
    if (index !== firstIndex && index !== lastIndex) return null;
    return (
      <text
        x={Number(x)}
        y={Number(y) + 20}
        fontSize={12}
        fontWeight={index === lastIndex ? 600 : 400}
        fill={INK}
        textAnchor="middle"
      >
        {`${oneDecimal(Number(value))} h`}
      </text>
    );
  };

  return (
    <div className="c-chart" role="img" aria-label={ariaLabel}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 16, right: 14, bottom: 0, left: 0 }} accessibilityLayer={false}>
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis
            dataKey="week"
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 12, fill: FAINT }}
            interval="preserveStartEnd"
            padding={{ left: 16, right: 16 }}
          />
          <YAxis
            ticks={ticks}
            domain={[0, top]}
            width={42}
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 12, fill: FAINT }}
            tickFormatter={(value: number) => `${value} h`}
          />
          <Tooltip
            cursor={{ stroke: GRID }}
            isAnimationActive={false}
            formatter={(value) => [`${oneDecimal(Number(value))} h`, seriesLabel]}
            contentStyle={{
              border: "1px solid #e6e3ec",
              borderRadius: 6,
              fontSize: 12,
              color: INK,
              boxShadow: "none",
            }}
          />
          <ReferenceLine
            y={baselineHours}
            stroke={BASELINE}
            strokeWidth={1.5}
            strokeDasharray="6 4"
            label={{ value: baselineLabel, position: "insideBottomRight", fontSize: 12, fill: FAINT }}
          />
          <ReferenceLine
            y={targetHours}
            stroke={INK}
            strokeWidth={1}
            strokeDasharray="2 3"
            label={{ value: targetLabel, position: "insideBottomLeft", fontSize: 12, fill: INK }}
          />
          <Line
            type="linear"
            dataKey="hours"
            name={seriesLabel}
            stroke={SERIES}
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
            dot={{ r: 3, fill: "#ffffff", stroke: SERIES, strokeWidth: 2 }}
            activeDot={{ r: 4, fill: "#ffffff", stroke: SERIES, strokeWidth: 2 }}
            connectNulls
            isAnimationActive={false}
          >
            <LabelList dataKey="hours" content={pointLabel as never} />
          </Line>
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
