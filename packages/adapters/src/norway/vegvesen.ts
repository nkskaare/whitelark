// Statens vegvesen's road weather stations (DATEX II 3.1): many on mountain passes. A user name and password from
// Statens vegvesen (free; "Request access to DATEX"), sent as basic auth and never shown to users. NLOD; credit
// Statens vegvesen. Norwegian text is not translated.
//
//   GetMeasurementWeatherSiteTable  the stations: id, name, position, which sensors (no height)
//   GetMeasuredWeatherData          the latest values of every station, renewed every 10 minutes (no history)
//
// The feed has only "now": the service keeps what it fetches. A value measured at 11:50 counts for the hour ending at
// 12:00 (the latest wins, so the hour holds its last 10 minutes); precipitation intensity (mm/h) stands for the hour's
// amount.
import type { BBox, Station, StationElement, StationHours, StationSource, StationValues } from '@whitelark/core';
import { getText } from '../common/http';
import { child, findAll, numberOf, parseXml, textOf, type XmlNode } from '../common/xml';

const BASE = 'https://datex-server-get-v3-1.atlas.vegvesen.no/datexapi';
const HOUR = 3600e3;
/** DATEX II gives wind speed in km/h. */
const KMH = 1 / 3.6;

const SENSORS: Record<string, StationElement[]> = {
  temperatureInformation: ['temperature'],
  windInformation: ['windSpeed', 'windGust', 'windDirection'],
  precipitationInformation: ['precipitation'],
  humidityInformation: ['humidity'],
};

/** The stations of the site table that measure wind or air temperature, inside the box. */
export function stationsFromSiteTable(xml: string, bbox: BBox): Station[] {
  const out: Station[] = [];
  for (const site of findAll(parseXml(xml), 'measurementSite')) {
    const id = site.attrs.id ?? textOf(site, 'measurementSiteIdentification');
    const pc = findAll(site, 'pointCoordinates')[0];
    const lat = numberOf(pc, 'latitude'),
      lon = numberOf(pc, 'longitude');
    if (!id || lat == null || lon == null || lat < bbox.south || lat > bbox.north || lon < bbox.west || lon > bbox.east)
      continue;
    const els = new Set<StationElement>();
    for (const t of findAll(site, 'specificMeasurementValueType'))
      for (const e of SENSORS[t.text.trim()] ?? []) els.add(e);
    if (!els.has('windSpeed') && !els.has('temperature')) continue;
    out.push({
      id: `SVV:${id}`,
      name: textOf(site, 'measurementSiteName/values/value') || id,
      position: { lat, lon },
      elevation: NaN,
      owners: ['Statens vegvesen'],
      elements: [...els],
      source: 'Statens vegvesen (DATEX)',
    });
  }
  return out;
}

/** The values in one physical quantity's basic data. */
function valuesOf(bd: XmlNode | undefined): StationValues {
  const v: StationValues = {};
  if (!bd) return v;
  const set = (el: StationElement, x: number | undefined, f = 1) => {
    if (x != null && Number.isFinite(x)) v[el] = x * f;
  };
  set('temperature', numberOf(bd, 'temperature/airTemperature/temperature'));
  set('humidity', numberOf(bd, 'humidity/relativeHumidity/percentage'));
  set('windSpeed', numberOf(bd, 'wind/windSpeed/windSpeed'), KMH);
  set('windGust', numberOf(bd, 'wind/maximumWindSpeed/windSpeed'), KMH);
  set('windDirection', numberOf(bd, 'wind/windDirectionBearing/directionBearing'));
  set('precipitation', numberOf(bd, 'precipitationDetail/precipitationIntensity/millimetresPerHourIntensity'));
  return v;
}

/** The measured-data snapshot as one hour per station: the hour ending at or after the measurement. */
export function hoursFromMeasurements(xml: string): StationHours {
  const out: StationHours = {};
  for (const sm of findAll(parseXml(xml), 'siteMeasurements')) {
    const id = child(sm, 'measurementSiteReference')?.attrs.id;
    const t = Date.parse(textOf(sm, 'measurementTimeDefault/timeValue') ?? '');
    if (!id || !Number.isFinite(t)) continue;
    const values: StationValues = {};
    for (const pq of findAll(sm, 'physicalQuantity')) Object.assign(values, valuesOf(findAll(pq, 'basicData')[0]));
    if (values.precipitation !== undefined) values.precipitation = Math.max(0, values.precipitation);
    if (values.windDirection !== undefined) values.windDirection %= 360;
    if (Object.keys(values).length)
      out[`SVV:${id}`] = [{ time: new Date(Math.ceil(t / HOUR) * HOUR).toISOString(), values }];
  }
  return out;
}

export class VegvesenAdapter implements StationSource {
  readonly id = 'vegvesen';
  constructor(
    private user: string,
    private password: string,
    private base = BASE,
  ) {}

  private get(publication: string) {
    return getText(`${this.base}/${publication}/pullsnapshotdata`, {
      headers: { Authorization: `Basic ${btoa(`${this.user}:${this.password}`)}`, Accept: 'application/xml' },
    });
  }

  async stations(bbox: BBox): Promise<Station[]> {
    return stationsFromSiteTable(await this.get('GetMeasurementWeatherSiteTable'), bbox);
  }

  /** Only the latest values exist: those of the asked stations that fall inside the span. */
  async hours(stationIds: string[], from: Date, to: Date): Promise<StationHours> {
    const all = hoursFromMeasurements(await this.get('GetMeasuredWeatherData'));
    const want = new Set(stationIds),
      out: StationHours = {};
    for (const [id, hs] of Object.entries(all)) {
      const keep = hs.filter((h) => {
        const t = Date.parse(h.time);
        return t >= from.getTime() && t <= to.getTime() + HOUR;
      });
      if (want.has(id) && keep.length) out[id] = keep;
    }
    return out;
  }
}
