import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Menu,
  X,
  Radio,
  Database,
  Sparkles,
  CirclePlay,
  ChevronRight,
} from 'lucide-react';
import { metrics, useScenario, type Scenario } from './simulation';
import { Monitoring, Assistant } from './monitoring';
import { Architecture } from './architecture';
import greenhouse from './greenhouse.webp';
import mobile from './mobile.webp';
import '@fontsource-variable/manrope';
import '@fontsource/instrument-serif/latin-400-italic.css';
import './showcase.css';

const repository = 'https://github.com/yanghangabriel/SmartFarmAI';
const links = [
  ['overview', 'Overview'],
  ['demo', 'Interactive Demo'],
  ['assistant', 'AI Assistant'],
  ['technology', 'How It Works'],
] as const;

function Logo() {
  return (
    <a className="brand" href="#overview">
      <svg
        aria-hidden="true"
        width="38"
        height="38"
        viewBox="0 0 40 40"
        fill="none"
      >
        <path fill="#147348" d="M5 34C-1 11 14 5 36 3c0 23-8 36-27 32L25 17Z" />
        <path stroke="white" strokeWidth="2" d="m6 35 17-18m-9 10v-9m4 5h8" />
        {[
          [14, 17],
          [24, 16],
          [27, 23],
        ].map(([cx, cy]) => (
          <circle key={cx} cx={cx} cy={cy} r="2" fill="white" />
        ))}
      </svg>
      SmartFarm<span>AI</span>
    </a>
  );
}
function Navbar() {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState('overview');
  const toggle = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    function update() {
      const bottom =
        window.scrollY + innerHeight >=
        document.documentElement.scrollHeight - 2;
      setActive(
        bottom
          ? 'technology'
          : (links
              .filter(
                ([id]) =>
                  (document.getElementById(id)?.getBoundingClientRect().top ??
                    Infinity) <= 140,
              )
              .at(-1)?.[0] ?? 'overview'),
      );
    }
    update();
    window.addEventListener('scroll', update);
    return () => window.removeEventListener('scroll', update);
  }, []);
  return (
    <header
      className="mast"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          setOpen(false);
          toggle.current?.focus();
        }
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
      onClick={(e) => {
        if ((e.target as Element).closest('a')) setOpen(false);
      }}
    >
      <div className="wrap row">
        <Logo />
        <button
          className="toggle"
          ref={toggle}
          aria-label={open ? 'Close navigation' : 'Open navigation'}
          aria-expanded={open}
          aria-controls="nav"
          onClick={() => setOpen(!open)}
        >
          {open ? <X /> : <Menu />}
        </button>
        <nav id="nav" className={open ? 'open' : ''}>
          {links.map(([id, label]) => (
            <a
              key={id}
              href={'#' + id}
              aria-current={active === id ? 'location' : undefined}
            >
              {label}
            </a>
          ))}
          <a className="mobile-source" href={repository}>
            GitHub <ArrowUpRight />
          </a>
        </nav>
        <div className="actions">
          <a
            className="github"
            href={repository}
            aria-label="GitHub repository"
          >
            <svg width="23" height="23" viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 0a12 12 0 0 0-3.79 23.39c.6.11.82-.26.82-.58v-2.23c-3.34.72-4.04-1.42-4.04-1.42-.55-1.39-1.34-1.76-1.34-1.76-1.09-.74.08-.73.08-.73 1.2.09 1.84 1.24 1.84 1.24 1.07 1.83 2.81 1.3 3.5.99.11-.78.42-1.3.76-1.6-2.67-.3-5.47-1.33-5.47-5.93 0-1.31.47-2.38 1.24-3.22-.12-.3-.54-1.52.12-3.18 0 0 1-.32 3.3 1.23a11.5 11.5 0 0 1 6 0c2.3-1.55 3.3-1.23 3.3-1.23.66 1.66.24 2.88.12 3.18 1 1 1.24 2 1.24 3.22 0 4.62-2.81 5.62-5.48 5.92.43.38.81 1.11.81 2.23v3.29c0 .32.22.7.83.58A12 12 0 0 0 12 0" />
            </svg>
          </a>
          <a href="#demo" className="btn">
            Launch Demo <ArrowUpRight />
          </a>
        </div>
      </div>
    </header>
  );
}
function Hero({ data }: { data: Scenario }) {
  return (
    <section id="overview" className="hero">
      <picture>
        <source media="(max-width:600px)" srcSet={mobile} />
        <img src={greenhouse} alt="" fetchPriority="high" />
      </picture>
      <div className="wrap">
        <div className="intro">
          <p className="eyebrow">
            <Radio /> Intelligent greenhouse monitoring
          </p>
          <h1>
            Your greenhouse,
            <br />
            <em>understood by AI.</em>
          </h1>
          <p className="lead">
            Turn sensor data into actionable insights. Monitor conditions,
            detect problems early, and get AI-assisted recommendations for your
            greenhouse.
          </p>
          <div className="actions">
            <a className="btn lime" href="#demo">
              Explore Interactive Demo <ArrowRight />
            </a>
            <a className="btn outline" href="#technology">
              <CirclePlay /> See How It Works
            </a>
          </div>
          <small>
            <Database size={15} /> Public demo uses simulated sensor data
          </small>
        </div>
        <div className="scene">
          {metrics.slice(0, 2).map(({ icon: Icon, label, id, unit }) => (
            <div key={id} className={'tag ' + id}>
              <Icon />
              <div>
                {label}
                <strong>
                  {data.current[id]}
                  {unit}
                </strong>
              </div>
              <i />
            </div>
          ))}
          <a className="insight" href="#assistant">
            <Sparkles />
            <div>
              <b>AI Insight</b>
              <p>{data.summary}</p>
            </div>
            <ChevronRight />
          </a>
        </div>
      </div>
    </section>
  );
}
export function PortfolioDemo() {
  const data = useScenario();
  return (
    <div className="farm">
      <Navbar />
      <main>
        <Hero data={data} />
        <Monitoring data={data} />
        <Assistant data={data} />
        <Architecture repository={repository} />
      </main>
      <footer className="wrap row">
        <Logo />
        <a href="#overview">Back to top ↑</a>
      </footer>
    </div>
  );
}
