import { useState, lazy, Suspense } from 'react';
import {
  ArrowRight,
  Wifi,
  Warehouse,
  Sparkles,
  Bell,
  TriangleAlert,
  ChevronDown,
  RotateCcw,
  Flame,
  Activity,
  CircleCheck,
} from 'lucide-react';
import { limit, metrics, type Metric, type Scenario } from './simulation';

type Props = { data: Scenario };
const Trend = lazy(() => import('./trend'));
function Controls({ data: d, onAdvance }: Props & { onAdvance: () => void }) {
  return (
    <aside className={'scenario ' + (d.hot ? 'warn' : '')}>
      <div className="row">
        <Flame />
        <button
          aria-label="Reset simulation"
          title="Reset simulation"
          onClick={d.reset}
          disabled={d.initial}
        >
          <RotateCcw size={18} />
        </button>
      </div>
      <h3>See how SmartFarm AI responds.</h3>
      <p>
        {d.resolved
          ? 'The greenhouse has cooled to 27°C. The alert is resolved.'
          : d.ack
            ? 'Alert acknowledged. Simulate cooling to see how the greenhouse recovers.'
            : d.hot
              ? 'Temperature exceeded 30°C. Check the vents and verify the reading.'
              : d.rising
                ? 'Watch the sensor approach the 30°C limit.'
                : 'Trigger a heat event to see how alerts and AI recommendations change above 30°C.'}
      </p>
      <button className="btn" onClick={onAdvance}>
        {d.action}
        <ArrowRight />
      </button>
      <a href="#assistant">
        <Sparkles size={17} /> View AI analysis
      </a>
    </aside>
  );
}
export function Monitoring({ data: d }: Props) {
  const [metric, setMetric] = useState<Metric>(metrics[0]);
  const [hours, setHours] = useState(12);
  return (
    <section className="wrap block" id="demo">
      <p className="eyebrow">
        <Activity /> Interactive demo
      </p>
      <div className="row heading">
        <h2>Experience SmartFarm AI</h2>
        <small>
          <i className="dot" /> Simulation active
        </small>
      </div>
      <div className="dashboard">
        <div className="row station">
          <div>
            <Warehouse />
            <b>North Greenhouse</b>
            <span className={d.hot ? 'warning' : 'healthy'} role="status">
              {d.hot ? <TriangleAlert /> : <CircleCheck />}
              {d.status}
            </span>
          </div>
          <small>
            <Wifi /> Sensor connected <span>Updated {d.current.time} UTC</span>
          </small>
        </div>
        <div className="metrics">
          {metrics.map((m) => (
            <button
              aria-pressed={m === metric}
              onClick={() => setMetric(m)}
              key={m.id}
            >
              <span>
                <m.icon style={{ color: m.color }} />
                {m.label}
              </span>
              <strong>
                {d.current[m.id].toLocaleString('en-US')}
                <sup>{m.unit}</sup>
              </strong>
            </button>
          ))}
        </div>
        <div className="monitor">
          <div className="graph">
            <div className="row">
              <h3>
                {metric.label} <small>UTC</small>
              </h3>
              <div className="ranges">
                {[1, 6, 12, 24].map((h) => (
                  <button
                    key={h}
                    onClick={() => setHours(h)}
                    aria-pressed={hours === h}
                  >
                    {h}h
                  </button>
                ))}
              </div>
            </div>
            <Suspense fallback={<div className="plot" />}>
              <Trend data={d} metric={metric} hours={hours} />
            </Suspense>
            <div
              key={d.status}
              className={'notice ' + (d.hot ? 'warning' : '')}
              role="status"
            >
              <Bell />
              {d.hot
                ? `1 active alert · ${d.status} · ${d.current.temperature}°C exceeds 30°C`
                : d.resolved
                  ? 'Heat alert resolved · No active alerts'
                  : 'No active alerts'}
            </div>
          </div>
          <Controls
            data={d}
            onAdvance={() => {
              if (d.initial) {
                setMetric(metrics[0]);
                setHours(1);
              }
              d.advance();
            }}
          />
        </div>
      </div>
    </section>
  );
}
const questions = [
  'Are conditions within range?',
  'Why is the temperature rising?',
  'What should I check first?',
  'Summarize today’s conditions.',
  'Explain the latest alert.',
];
export function Assistant({ data: d }: Props) {
  const [question, ask] = useState(0);
  const [show, toggle] = useState(false);
  const { temperature: t, humidity: h, time } = d.current;
  const peak = Math.max(
    ...d.history.filter((s) => s.minutes >= 0).map((s) => s.temperature),
  );
  const replies = [
    d.summary + ' Only temperature has a configured limit in this demo.',
    d.resolved
      ? 'The rise has ended. Temperature fell from 34°C to 27°C.'
      : (d.rising || d.hot
          ? 'Temperature has climbed from 24.6°C since noon. '
          : 'Temperature rose gradually this morning. ') +
        'Sunlight and limited airflow could both contribute.',
    d.hot || d.resolved
      ? 'Check that the vents opened during the spike. Compare the timing with the first reading above 30°C.'
      : 'Start by checking sensor placement. Direct sun can affect a temperature reading.',
    `Since midnight UTC, temperature peaked at ${peak}°C. Humidity is now ${h}% and soil moisture is ${d.current.soil}%.`,
    d.hot || d.resolved
      ? `At 12:30 UTC, the sensor recorded 30.4°C and triggered a heat alert. ${d.status}.`
      : 'No alerts yet. The heat alert triggers when a reading exceeds 30°C.',
  ];
  return (
    <section id="assistant">
      <div className="wrap block">
        <p className="eyebrow">
          <Sparkles />
          AI Assistant
        </p>
        <h2>
          From sensor data to <em>actionable insights.</em>
        </h2>
        <div className="split">
          <div className="evidence">
            <h3>North Greenhouse · {time} UTC</h3>
            <strong>{t}°C</strong> &nbsp; {h}% humidity
            <Suspense fallback={<div className="plot" />}>
              <Trend
                data={d}
                metric={metrics[0]}
                hours={2}
                highlight={show || d.hot || d.resolved}
                compact
              />
            </Suspense>
            <p>
              {d.status} · {+Math.abs(limit - t).toFixed(1)}°C{' '}
              {d.hot ? 'above' : 'below'} the upper limit
            </p>
            <button aria-expanded={show} onClick={() => toggle(!show)}>
              View supporting data <ChevronDown />
            </button>
            {show && (
              <ul>
                {d.history
                  .filter((s) => s.minutes >= 705)
                  .map((s) => (
                    <li key={s.time}>
                      {s.time} UTC · {s.temperature}°C · {s.humidity}% humidity
                    </li>
                  ))}
              </ul>
            )}
          </div>
          <article>
            <h3>
              <Sparkles /> AI Farming Assistant
            </h3>
            <small>
              Simulated responses based on demo readings. No live AI calls.
            </small>
            <div
              className="response"
              key={question + String(d.hot) + String(d.resolved)}
            >
              <b>{questions[question]}</b>
              <div aria-live="polite">
                <p>{replies[question]}</p>
                <p>
                  At {time} UTC, the sensor reads {t}°C against a 30°C limit.
                </p>
              </div>
              <h4>Recommended actions</h4>
              <ol>
                <li>
                  {d.hot
                    ? 'Inspect fans and vents for obstructions.'
                    : d.resolved
                      ? 'Confirm the temperature stays below 30°C.'
                      : 'Monitor the next reading for a sustained rise.'}
                </li>
                <li>
                  Verify the reading with a nearby thermometer before changing
                  settings.
                </li>
              </ol>
              <small>
                Sensor data alone cannot establish the cause of a change.
              </small>
            </div>
            <div className="questions">
              {questions.map((q, i) => (
                <button
                  key={q}
                  aria-pressed={i === question}
                  onClick={() => ask(i)}
                >
                  {q}
                </button>
              ))}
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}
