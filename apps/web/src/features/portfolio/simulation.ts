import { useState, useEffect } from 'react';
import { Thermometer, Droplets, Sun, Sprout } from 'lucide-react';

export const metrics = [
  {
    id: 'temperature',
    label: 'Temperature',
    unit: '°C',
    icon: Thermometer,
    color: '#c86429',
  },
  {
    id: 'humidity',
    label: 'Humidity',
    unit: '%',
    icon: Droplets,
    color: '#297fa8',
  },
  {
    id: 'soil',
    label: 'Soil moisture',
    unit: '%',
    icon: Sprout,
    color: '#18805d',
  },
  {
    id: 'light',
    label: 'Light intensity',
    unit: ' lx',
    icon: Sun,
    color: '#b57c0b',
  },
] as const;
export type Metric = (typeof metrics)[number];
export const limit = 30;
const temperatures = [
  24.6, 25.2, 26.5, 27.4, 28.8, 29.7, 30.4, 31.8, 33, 34, 27,
];
const peak = temperatures.length - 2;
export function clock(minutes: number) {
  return new Date(minutes * 60000).toISOString().slice(11, 16);
}
function sample(
  minutes: number,
  temperature: number,
  humidity: number,
  soil: number,
  light: number,
) {
  return {
    minutes,
    time: clock(minutes),
    temperature: +temperature.toFixed(1),
    humidity: Math.round(humidity),
    soil: Math.round(soil),
    light: Math.round(light),
  };
}
// Quarter-hour samples ending at noon UTC.
const baseline = Array.from({ length: 97 }, (_, i) => {
  const minutes = 720 + (i - 96) * 15;
  const angle = ((i - 96) * Math.PI) / 48;
  const wave = Math.sin(i * 1.7) * 0.23 + Math.sin(i * 0.55) * 0.36;
  const temperature =
    21.5 + (3.1 * Math.cos(angle - 0.65)) / Math.cos(0.65) + wave;
  return sample(
    minutes,
    temperature,
    68 + (24.6 - temperature) * 1.9 + wave,
    44 - 3 * Math.cos(angle) + wave,
    Math.max(0, 12840 * Math.cos(angle) * (1 + wave * 0.15)),
  );
});
const event = temperatures.map((t, i) =>
  sample(720 + i * 5, t, 68 - (t - 24.6) * 1.18, 41 - i * 0.2, 12840 + 180 * i),
);
export function useScenario() {
  const [step, setStep] = useState(0);
  const [ack, setAck] = useState(false);
  const rising = step > 0 && step < peak;
  useEffect(() => {
    if (!rising) return;
    const timer = setInterval(() => setStep((s) => Math.min(s + 1, peak)), 180);
    return () => clearInterval(timer);
  }, [rising]);
  const current = event[step]!;
  const hot = current.temperature > limit;
  const resolved = step > peak;
  const status = resolved
    ? 'Resolved'
    : ack
      ? 'Acknowledged'
      : hot
        ? 'Heat alert'
        : rising
          ? 'Warming'
          : 'Healthy';
  const summary = hot
    ? `Temperature is ${+(current.temperature - limit).toFixed(1)}°C above the limit. Check ventilation.`
    : resolved
      ? 'Temperature is back below the limit at 27°C.'
      : rising
        ? 'Temperature is rising toward the 30°C limit.'
        : 'Temperature is within range. No active alerts.';
  function advance() {
    if (!step)
      setStep(
        matchMedia('(prefers-reduced-motion: reduce)').matches ? peak : 1,
      );
    else if (rising) setStep(peak);
    else if (!ack && !resolved) setAck(true);
    else if (!resolved) setStep(peak + 1);
    else reset();
  }
  function reset() {
    setStep(0);
    setAck(false);
  }
  return {
    initial: step === 0,
    current,
    history: [...baseline.slice(0, -1), ...event.slice(0, step + 1)],
    hot,
    resolved,
    status,
    ack,
    rising,
    summary,
    advance,
    reset,
    action: !step
      ? 'Simulate heat event'
      : rising
        ? 'Skip to peak'
        : resolved
          ? 'Reset scenario'
          : ack
            ? 'Simulate recovery'
            : 'Acknowledge alert',
  };
}
export type Scenario = ReturnType<typeof useScenario>;
