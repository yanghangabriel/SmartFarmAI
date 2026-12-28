import {
  AreaChart,
  Area,
  ReferenceLine,
  ReferenceArea,
  CartesianGrid,
  Tooltip,
  XAxis,
  YAxis,
  ResponsiveContainer,
} from 'recharts';
import { clock, limit, type Metric, type Scenario } from './simulation';
type Props = { data: Scenario };
export default function Trend({
  data,
  metric,
  hours,
  highlight = false,
  compact = false,
}: Props & {
  metric: Metric;
  hours: number;
  highlight?: boolean;
  compact?: boolean;
}) {
  const { current, history } = data;
  const { id, label, unit } = metric;
  const end = current.minutes;
  const start = end - hours * 60;
  const samples = history.filter((p) => p.minutes >= start);
  const temp = id === 'temperature';
  const color = temp && data.hot ? '#c75c24' : compact ? '#c5f277' : '#148156';
  const gradient = compact ? 'evidence' : 'trend';
  const ticks = Array.from({ length: 5 }, (_, i) => start + hours * 15 * i);
  return (
    <>
      <div className="plot" key={id + hours}>
        <ResponsiveContainer width="100%" height="100%" minWidth={1}>
          <AreaChart
            data={samples}
            margin={{ right: 20, top: 10, bottom: 0, left: 0 }}
            title={label + ' over the last ' + hours + ' hours (UTC)'}
          >
            <defs>
              <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor={color} stopOpacity=".35" />
                <stop offset="1" stopColor={color} stopOpacity=".02" />
              </linearGradient>
            </defs>
            <CartesianGrid
              vertical={false}
              stroke={compact ? '#345449' : '#e5ebe7'}
            />
            <XAxis
              dataKey="minutes"
              type="number"
              domain={[start, end]}
              ticks={ticks}
              tickFormatter={clock}
              axisLine={false}
              tick={{ fill: compact ? '#d3e7da' : '#495950' }}
              tickLine={false}
              dy={7}
            />
            <YAxis
              domain={temp ? [15, 35] : ['auto', 'auto']}
              ticks={temp ? [15, 20, 25, 30, 35] : undefined}
              axisLine={false}
              tick={{ fill: compact ? '#d3e7da' : '#495950' }}
              tickLine={false}
              width={48}
              tickFormatter={(v) =>
                id === 'light' ? Number((v / 1000).toFixed(2)) + 'k' : v + unit
              }
            />
            {temp && (
              <ReferenceArea
                y1={limit}
                y2={35}
                fill="#ef9937"
                fillOpacity={0.09}
              />
            )}
            {highlight && (
              <ReferenceArea
                x1={Math.min(705, end - 20)}
                x2={end}
                fill="#c5f277"
                fillOpacity={0.18}
              />
            )}
            {temp && (
              <ReferenceLine
                y={limit}
                stroke="#d58b31"
                strokeDasharray="5 4"
                label={{
                  value: '30°C limit',
                  position: 'insideTopLeft',
                  fill: compact ? '#ffd496' : '#904d10',
                  fontSize: 11,
                }}
              />
            )}
            <Tooltip
              labelFormatter={(v) => clock(Number(v)) + ' UTC'}
              contentStyle={{
                borderRadius: 10,
                color: '#17382c',
                border: '1px solid #dde7df',
              }}
              itemStyle={{ color: '#176842' }}
            />
            <Area
              name={label}
              unit={unit}
              type="linear"
              dataKey={id}
              stroke={color}
              strokeWidth={2.6}
              fill={'url(#' + gradient + ')'}
              isAnimationActive={false}
              activeDot={{ r: 5 }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <span className="sr-only">
        {label} ranges from {Math.min(...samples.map((s) => s[id]))}
        {unit} to {Math.max(...samples.map((s) => s[id]))}
        {unit} over {hours} hours. Latest reading {current[id]}
        {unit} at {current.time} UTC.
      </span>
    </>
  );
}
