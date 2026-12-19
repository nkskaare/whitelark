// One observation, in the side panel: where, when and who, then each part the observer recorded (danger signs,
// avalanche activity and avalanches, their assessment and problems, weather, the snow surface, the snow profile and
// tests, photos). Free text stays in the observer's language. Profiles and tests also come in plain language, read
// with NVE's field handbook, next to the original notation.
import { CardHead } from './CardHead';
import { Button } from './Button';
import { Section } from './Section';
import { useMemo, type ReactNode } from 'react';
import { TbArrowLeft, TbExternalLink, TbEye } from 'react-icons/tb';
import {
  INSIGHT_NOTE,
  LEMON_WORDS,
  STABILITY_COLORS,
  STABILITY_WORDS,
  profileInsight,
  testText,
  type ElevationBand,
  type Lemons,
  type Observation,
  type Stability,
  type StabilityTest,
} from '@whitelark/core';
import { SnowProfileGraph } from './SnowProfileGraph';
import { AspectRose } from './AspectRose';
import { KindDots } from './NearbyObservations';
import { InfoTip } from './InfoTip';
import type { Photos } from './PhotoViewer';
import './ObservationCard.css';

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
const ago = (iso: string) => {
  const h = (Date.now() - Date.parse(iso)) / 3.6e6;
  return h < 1
    ? `${Math.max(1, Math.round(h * 60))} min ago`
    : h < 48
      ? `${Math.round(h)} h ago`
      : `${Math.round(h / 24)} d ago`;
};
const band = (e?: ElevationBand) =>
  !e
    ? ''
    : e.kind === 'all'
      ? 'all elevations'
      : e.kind === 'above'
        ? `above ${e.m} m`
        : e.kind === 'below'
          ? `below ${e.m} m`
          : e.kind === 'between'
            ? `${e.lower}–${e.upper} m`
            : `below ${e.lower} and above ${e.upper} m`;
const compass = (d: number) =>
  ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round((((d % 360) + 360) % 360) / 45) % 8];
const Free = ({ text }: { text?: string }) => (text ? <p className="free">{text}</p> : null);

/** One part of the observation, folding to its heading like the side panel's sections (remembered per part). */
function Part({ title, info, children }: { title: string; info?: ReactNode; children: ReactNode }) {
  return (
    <Section id={`obs-${title}`} className="obs-part" title={title} info={info}>
      {children}
    </Section>
  );
}

const StabilityChip = ({ s }: { s?: Stability }) =>
  s ? (
    <span className="stab" style={{ background: STABILITY_COLORS[s], color: s === 'very-poor' ? '#fff' : '#000' }}>
      {STABILITY_WORDS[s]}
    </span>
  ) : null;

function TestRow({ t }: { t: StabilityTest }) {
  const { text, stability } = testText(t);
  return (
    <div className="test-row">
      <code>{notation(t)}</code>
      <StabilityChip s={stability} />
      {t.observerRating && (
        <span className="rating" title="The observer's own rating">
          {t.observerRating}
        </span>
      )}
      <span className="said">{text}</span>
      <Free text={t.comment} />
    </div>
  );
}

/** A test's notation: the source's own, or written out from the parsed result. */
export function notation(t: StabilityTest): string {
  if (t.raw) return t.raw;
  const d = t.depthCm != null ? `@${Math.round(t.depthCm)}cm` : '';
  const f = t.fracture ? `(${[t.fracture.quality, t.fracture.type].filter(Boolean).join(',')})` : '';
  switch (t.kind) {
    case 'ECT':
      return `ECT${t.result}${t.taps ?? ''}${d}${f}`;
    case 'CT':
      return `CT${t.load}${t.taps ?? ''}${d}${f}`;
    case 'PST':
      return `PST ${t.cutCm}/${t.columnCm} ${t.result}${t.depthCm != null ? ` ${Math.round(t.depthCm)}` : ''}`;
    case 'RB':
      return `RB${t.score}${t.scoreTo ? `-${t.scoreTo}` : ''}${d}`;
    case 'LBT':
      return `LBT${d}${f}`;
    case 'ST':
      return `ST${t.load}${d}${f}`;
    default:
      return '?';
  }
}

export function ObservationCard({
  obs: o,
  onPhoto,
  onBack,
  onClose,
}: {
  obs: Observation;
  /** Open the photos big, at this one (ui/PhotoViewer). */
  onPhoto: (photos: Photos, i: number) => void;
  onBack?: () => void;
  onClose: () => void;
}) {
  const d = o.detail ?? {};
  const p = d.profile;
  const tests = [...(p?.tests ?? []), ...(d.tests ?? [])];
  const insight = useMemo(() => (p?.layers.length ? profileInsight(p) : undefined), [p]);
  const w = insight?.weak[0];
  return (
    <div className="card obs-card">
      <CardHead
        icon={TbEye}
        title={<b>{o.title}</b>}
        back={onBack && { icon: TbArrowLeft, label: 'Back', onClick: onBack }}
        onClose={onClose}
      />
      <div className="obs-head">
        <KindDots kinds={o.kinds} />
        <span>
          {when(o.time)} · {ago(o.time)}
        </span>
        {o.elevation != null && <span>{o.elevation} m</span>}
        {o.observer && <span className="muted">{o.observer}</span>}
        {o.url && (
          <a href={o.url} target="_blank" rel="noreferrer" title="Open in Regobs">
            <TbExternalLink />
          </a>
        )}
      </div>

      {!o.detail && <pre className="free">{o.summary}</pre>}

      {d.dangerSigns && (
        <Part title="Danger signs">
          <ul className="plain">
            {d.dangerSigns.map((s, i) => (
              <li key={i}>
                <b>{s.sign}</b>
                <Free text={s.comment} />
              </li>
            ))}
          </ul>
        </Part>
      )}
      {d.avalanches && (
        <Part title="Avalanche">
          {d.avalanches.map((a, i) => (
            <div key={i} className="row-rose">
              {a.aspects.length > 0 && <AspectRose aspects={a.aspects} size={30} />}
              <div>
                <b>{[a.type, a.size && `size ${a.size}`].filter(Boolean).join(', ') || 'Avalanche'}</b>
                <div className="muted">
                  {[
                    a.trigger,
                    a.terrain,
                    a.startM != null && `from ${a.startM} m${a.stopM != null ? ` to ${a.stopM} m` : ''}`,
                    a.time && when(a.time),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
                <Free text={a.comment} />
              </div>
            </div>
          ))}
        </Part>
      )}
      {d.activity && (
        <Part title="Avalanche activity">
          {d.activity.map((a, i) => (
            <div key={i} className="row-rose">
              {a.aspects.length > 0 && <AspectRose aspects={a.aspects} size={30} />}
              <div>
                <b>{a.count}</b>
                {a.type && ` · ${a.type}`}
                {a.size && ` · size ${a.size}`}
                <div className="muted">{[a.trigger, band(a.elevation)].filter(Boolean).join(' · ')}</div>
                <Free text={a.comment} />
              </div>
            </div>
          ))}
        </Part>
      )}
      {(d.assessment || d.problems) && (
        <Part title="The observer's assessment">
          {d.assessment?.danger != null && (
            <div>
              Danger level <b>{d.assessment.danger}</b>
              {d.assessment.forecastRight != null && (
                <span className="muted"> · forecast {d.assessment.forecastRight ? 'right' : 'not right'}</span>
              )}
            </div>
          )}
          {d.problems?.map((pr, i) => (
            <div key={i} className="row-rose">
              <AspectRose aspects={pr.aspects} size={30} />
              <div>
                <b>{pr.label}</b>
                <div className="muted">
                  {[band(pr.elevation), pr.depth, pr.trigger, pr.size].filter(Boolean).join(' · ')}
                </div>
                {pr.lemons && (
                  <div className="lemons">
                    {[
                      pr.lemons.easy && 'collapses easily',
                      pr.lemons.thin && 'thin weak layer',
                      pr.lemons.soft && 'soft slab above',
                      pr.lemons.crystal && 'big crystals',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                )}
                <Free text={pr.comment} />
              </div>
            </div>
          ))}
          <Free text={d.assessment?.comment} />
        </Part>
      )}
      {(d.weather || d.surface) && (
        <Part title="Weather and snow surface">
          {d.weather && (
            <div>
              {[
                d.weather.precipitation,
                d.weather.airC != null && `${d.weather.airC} °C`,
                d.weather.windMs != null &&
                  `wind ${d.weather.windMs} m/s${d.weather.windFromDeg != null ? ` from ${compass(d.weather.windFromDeg)}` : ''}`,
                d.weather.cloudPct != null && `${d.weather.cloudPct} % cloud`,
              ]
                .filter(Boolean)
                .join(' · ')}
            </div>
          )}
          {d.surface && (
            <div>
              {[
                d.surface.type,
                d.surface.newSnowCm != null && `${d.surface.newSnowCm} cm new snow`,
                d.surface.snowDepthCm != null && `${d.surface.snowDepthCm} cm deep`,
                d.surface.drift,
                d.surface.skiing && `skiing: ${d.surface.skiing.toLowerCase()}`,
              ]
                .filter(Boolean)
                .join(' · ')}
            </div>
          )}
          <Free text={d.weather?.comment} />
          <Free text={d.surface?.comment} />
        </Part>
      )}
      {(p || tests.length > 0) && (
        <Part title="Snow profile and tests" info={INSIGHT_NOTE}>
          {p && (
            <>
              <div className="muted">
                {[
                  p.totalCm != null && `${Math.round(p.totalCm)} cm${p.toGround ? ' to the ground' : ''}`,
                  p.aspectDeg != null && `facing ${compass(p.aspectDeg)}`,
                  p.slopeDeg != null && `${p.slopeDeg}°`,
                  p.layers.length && `${p.layers.length} layers`,
                  p.temperatures.length && `${p.temperatures.length} temperatures`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
              {insight && (
                <div className="insight">
                  <b>{insight.headline}</b>
                  {w && (
                    <ul
                      className="lemon-list"
                      title="The handbook's questions about a weak layer: the more yes, the more worrying"
                    >
                      {(Object.keys(LEMON_WORDS) as (keyof Lemons)[]).map((k) => (
                        <li key={k} className={w.lemons[k] ? 'yes' : 'no'}>
                          {w.lemons[k] ? '✓' : '–'} {LEMON_WORDS[k]}
                        </li>
                      ))}
                    </ul>
                  )}
                  {insight.notes.map((n, i) => (
                    <p key={i} className="note">
                      {n}
                    </p>
                  ))}
                </div>
              )}
              {p.layers.length > 0 && <SnowProfileGraph profile={p} weak={w?.index} />}
              <Free text={p.comment} />
            </>
          )}
          {tests.map((t, i) => (
            <TestRow key={i} t={t} />
          ))}
        </Part>
      )}
      {d.photos && (
        <Part title="Photos">
          <div className="photos">
            {d.photos.map((ph, i) => (
              <button
                key={i}
                type="button"
                aria-label={`Open photo ${i + 1}`}
                title={[ph.caption, ph.credit && `© ${ph.credit}`].filter(Boolean).join(' · ')}
                onClick={() => onPhoto(d.photos!, i)}
              >
                <img src={ph.thumb} alt={ph.caption ?? 'Observation photo'} loading="lazy" />
              </button>
            ))}
          </div>
        </Part>
      )}
      <Free text={d.comment} />
    </div>
  );
}
