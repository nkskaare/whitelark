// Adapter: regObs snow observations → ObservationSource.
import type { BBox, Observation, ObservationSource } from '@snowy/core';
import { getJson } from './http';

type RegobsRegistration = {
  RegId: number;
  DtObsTime?: string;
  DtRegTime: string;
  Observer?: { NickName?: string };
  ObsLocation: { Latitude: number; Longitude: number; Height?: number; Title?: string };
  Summaries?: { RegistrationName: string; AdaptiveElements?: { facts?: { title: string; value: string }[] }[] }[];
  AvalancheActivityObs2?: unknown[];
  AvalancheObs?: unknown;
  DangerObs?: unknown[];
  SnowProfile2?: unknown;
  CompressionTest?: unknown[];
  AvalancheEvaluation3?: unknown;
  AvalancheEvalProblem2?: unknown[];
  WeatherObservation?: unknown;
  SnowSurfaceObservation?: unknown;
  Incident?: unknown;
};

const present = (v: unknown) => (Array.isArray(v) ? v.length > 0 : v != null);

function kinds(r: RegobsRegistration): string[] {
  const k: string[] = [];
  if (present(r.Incident)) k.push('incident');
  if (present(r.AvalancheObs) || present(r.AvalancheActivityObs2)) k.push('avalanche');
  if (present(r.DangerObs)) k.push('danger-sign');
  if (present(r.SnowProfile2) || present(r.CompressionTest)) k.push('snow-profile');
  if (present(r.AvalancheEvaluation3) || present(r.AvalancheEvalProblem2)) k.push('assessment');
  if (present(r.WeatherObservation)) k.push('weather');
  if (present(r.SnowSurfaceObservation)) k.push('snow-surface');
  return k.length ? k : ['other'];
}

function summary(r: RegobsRegistration): string {
  return (r.Summaries ?? [])
    .map((s) => {
      const facts = (s.AdaptiveElements ?? []).flatMap((e) => e.facts ?? []);
      return `${s.RegistrationName}: ${facts.map((f) => `${f.title}: ${f.value}`).join('; ')}`;
    })
    .join('\n');
}

export class RegobsAdapter implements ObservationSource {
  readonly id = 'regobs';
  constructor(private maxRecords = 200, private langKey = 2 /* English */) {}

  async search(bbox: BBox, since: Date): Promise<Observation[]> {
    const fetchedAt = new Date().toISOString();
    const regs = await getJson<RegobsRegistration[]>('https://api.regobs.no/v5/Search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        LangKey: this.langKey,
        NumberOfRecords: this.maxRecords,
        SelectedGeoHazards: [10], // snow
        FromDtObsTime: since.toISOString(),
        Extent: {
          TopLeft: { Latitude: bbox.north, Longitude: bbox.west },
          BottomRight: { Latitude: bbox.south, Longitude: bbox.east },
        },
      }),
    });
    return regs.map((r) => ({
      source: this.id,
      fetchedAt,
      id: String(r.RegId),
      time: r.DtObsTime ?? r.DtRegTime,
      position: { lat: r.ObsLocation.Latitude, lon: r.ObsLocation.Longitude },
      elevation: r.ObsLocation.Height ?? undefined,
      kinds: kinds(r),
      title: r.ObsLocation.Title ?? 'Observation',
      summary: summary(r),
      observer: r.Observer?.NickName,
      url: `https://www.regobs.no/registration/${r.RegId}`,
    }));
  }
}
