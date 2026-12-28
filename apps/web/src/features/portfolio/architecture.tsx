import { useState } from 'react';
import {
  ArrowUpRight,
  Workflow,
  Radio,
  Network,
  Cpu,
  Database,
  PanelsTopLeft,
  Server,
  Sparkles,
} from 'lucide-react';

const icons = [
  Radio,
  Network,
  Cpu,
  Database,
  PanelsTopLeft,
  Server,
  Sparkles,
] as const;
const nodes = [
  [
    'IoT sensor',
    'The device publishes temperature, humidity, soil moisture and light intensity, plus heartbeats that indicate connectivity.',
  ],
  [
    'MQTT',
    'The broker routes device messages to the ingestion worker over subscribed topics.',
  ],
  [
    'Worker',
    'The Node.js worker validates device messages and calls PostgreSQL functions to record readings and heartbeats.',
  ],
  [
    'Supabase',
    'PostgreSQL stores readings, evaluates threshold rules and saves alerts. Supabase also provides sign-in and Realtime updates to React.',
  ],
  [
    'React',
    'The dashboard uses Supabase Auth and listens for changes. It requests greenhouse data and reports from Express using the signed-in session.',
  ],
  [
    'Express',
    'The API checks greenhouse permissions, queries Supabase and sends aggregated sensor readings and rules to OpenAI on request. It saves validated reports in Supabase.',
  ],
  [
    'OpenAI',
    'The Responses API returns a structured analysis to Express. Only the server holds the API key. This public demo runs entirely in the browser.',
  ],
] as const;
export function Architecture({ repository }: { repository: string }) {
  const [selected, select] = useState(5);
  return (
    <section id="technology" className="wrap block">
      <p className="eyebrow">
        <Workflow />
        How it works
      </p>
      <div className="row heading">
        <h2>Built from sensor to insight.</h2>
        <a href={repository}>
          View on GitHub <ArrowUpRight />
        </a>
      </div>
      <p>
        Explore the full-stack application behind this simulated demo. Select a
        component to see its role.
      </p>
      <div className="diagram">
        <svg
          viewBox="0 0 400 200"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path d="M50 50H350 M350 50V95H200V150 M67 150H333 M67 150V106H365V50" />
        </svg>
        {nodes.map(([name], i) => {
          const Icon = icons[i]!;
          return (
            <button
              key={name}
              aria-pressed={i === selected}
              onClick={() => select(i)}
            >
              <Icon className="node-icon" />
              {name}
            </button>
          );
        })}
      </div>
      <div className="detail" aria-live="polite">
        <h3>{nodes[selected]![0]}</h3>
        <p>{nodes[selected]![1]}</p>
      </div>
    </section>
  );
}
