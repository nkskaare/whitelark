// The photos on a route of the user's own (docs/PLAN-route-photos.md): the row on its card, adding some, and one seen big
// with its caption and place. The pictures and what is known of them are in photoStore.ts; where they lie on the line is
// core's `photosAlong`.
import { useRef, useState } from 'react';
import { TbCameraPlus, TbMapPin, TbMapPinOff, TbTrash } from 'react-icons/tb';
import { passesOf, PHOTO_FAR_M, PHOTO_LIMITS, type LatLon, type PlacedPhoto } from '@whitelark/core';
import { log } from '../log/log';
import { Chip } from '../ui/Button';
import { useSyncState } from '../account/syncing';
import { InfoTip } from '../ui/InfoTip';
import { PhotoViewer } from '../ui/PhotoViewer';
import { addPhoto, changePhoto, NotAPicture, removePhoto, type OwnPhoto } from './photoStore';
import type { RouteProfilePoint } from './profile';
import { km } from './timing';
import './RoutePhotos.css';

export type OwnPlaced = PlacedPhoto<OwnPhoto>;

/** Where the account keeps it too. */
const STATE = { waiting: ' · Waiting to be checked', refused: ' · Refused: only on this device', clear: '' };

const count = (n: number) => `${n} ${n === 1 ? 'photo' : 'photos'}`;

/** "4.2 km · 1640 m", or that it has no place. */
function whereOf({ at, d }: OwnPlaced, profile?: RouteProfilePoint[]): string {
  if (!at) return 'Not placed';
  if (d === undefined) return 'Beside the route';
  const here = profile?.reduce((a, b) => (Math.abs(b.d - d) < Math.abs(a.d - d) ? b : a));
  return here && Number.isFinite(here.elevation) ? `${km(d)} · ${Math.round(here.elevation)} m` : km(d);
}

export function RoutePhotos({
  route,
  line,
  photos,
  placing,
  onOpen,
  onStopPlacing,
}: {
  route: string;
  line: LatLon[];
  /** In the order of the route. */
  photos: OwnPlaced[];
  /** The map waits for a tap where one was taken. */
  placing: boolean;
  onOpen: (id: string) => void;
  onStopPlacing: () => void;
}) {
  const file = useRef<HTMLInputElement>(null);
  const [adding, setAdding] = useState<string>();
  const [says, setSays] = useState<string[]>([]);
  const { photos: kept } = useSyncState(),
    synced = kept || photos.some((p) => p.photo.state);
  const room = PHOTO_LIMITS.route - photos.length;

  const add = async (files: File[]) => {
    const take = files.slice(0, room);
    let far = 0,
      nowhere = 0,
      unread = 0,
      failed = 0;
    setSays([]);
    // One at a time: a phone's photos are large.
    for (const [i, f] of take.entries()) {
      setAdding(`Adding ${i + 1} of ${take.length}…`);
      try {
        await addPhoto(route, f, ({ at, ...facts }) => {
          if (!at) nowhere++;
          // No line yet: nothing to be far from.
          else if ((passesOf(line, at)[0]?.off ?? 0) > PHOTO_FAR_M) far++;
          else return { at, ...facts };
          return { taken: facts.taken };
        });
      } catch (err) {
        if (err instanceof NotAPicture) unread++;
        else {
          failed++;
          log.error('a photo was not kept', { err });
        }
      }
    }
    setAdding(undefined);
    setSays(
      [
        nowhere && `${count(nowhere)} without a place. Open one, then “Place on the map”.`,
        far && `${count(far)} taken more than ${PHOTO_FAR_M / 1000} km from this route, so not placed.`,
        unread && `${count(unread)} could not be read here. Try JPEG.`,
        failed && `${count(failed)} could not be kept. The device may be out of room.`,
        files.length > take.length && `A route has room for ${PHOTO_LIMITS.route} photos.`,
      ].filter((s) => typeof s === 'string'),
    );
  };

  return (
    <section className="route-photos">
      <h3>
        Photos
        <InfoTip label="About photos">
          <p>
            A photo that says where it was taken is put there on the route. Many phones leave that out: then you place
            it yourself.
          </p>
          <p>On an iPhone, pick from the library, with “Location” on under “Options”.</p>
          <p>
            {synced
              ? 'Photos are kept in your account, for your other devices. They are not shared.'
              : 'Photos stay on this device. They are not synced or shared.'}
          </p>
        </InfoTip>
      </h3>
      {placing && (
        <p className="placing" role="status">
          <b>Tap the map where it was taken.</b> <Chip onClick={onStopPlacing}>Cancel</Chip>
        </p>
      )}
      <div className="row">
        {photos.map((p, i) => {
          const where = whereOf(p);
          return (
            <button
              key={p.photo.id}
              type="button"
              aria-label={`Open photo ${i + 1}: ${p.photo.caption ?? where}`}
              title={[p.photo.caption, where].filter(Boolean).join(' · ')}
              onClick={() => {
                setSays([]);
                onOpen(p.photo.id);
              }}
            >
              <img src={p.photo.smallUrl} alt="" loading="lazy" />
              {!p.at && <TbMapPinOff size={16} aria-hidden />}
            </button>
          );
        })}
      </div>
      <Chip disabled={!!adding || room < 1} onClick={() => file.current?.click()}>
        <TbCameraPlus size={14} /> {adding ?? 'Add photos'}
      </Chip>
      <input
        ref={file}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = '';
          if (files.length) void add(files);
        }}
      />
      {says.map((s) => (
        <p key={s} className="hint" role="status">
          {s}
        </p>
      ))}
    </section>
  );
}

/** The photos big, with what can be changed under each. */
export function RoutePhotoViewer({
  photos,
  profile,
  start,
  onShow,
  onPlace,
  onClose,
}: {
  photos: OwnPlaced[];
  profile?: RouteProfilePoint[];
  /** The id of the first to show. */
  start: string;
  onShow: (id: string) => void;
  /** Asks for its place on the map. */
  onPlace: (id: string) => void;
  onClose: () => void;
}) {
  const [asked, setAsked] = useState<string>();
  return (
    <PhotoViewer
      label="Photos of the route"
      photos={photos.map(({ photo }) => ({ large: photo.largeUrl, thumb: photo.smallUrl }))}
      start={Math.max(
        0,
        photos.findIndex((p) => p.photo.id === start),
      )}
      onShow={(i) => photos[i] && onShow(photos[i].photo.id)}
      onClose={onClose}
      under={(i) => {
        const p = photos[i];
        if (!p) return null;
        const { id, caption } = p.photo;
        return (
          <div className="photo-own">
            <Caption key={id} text={caption} onSave={(caption) => changePhoto(id, { caption })} />
            <span>
              {whereOf(p, profile)}
              {p.photo.state && STATE[p.photo.state]}
            </span>
            <Chip onClick={() => onPlace(id)}>
              <TbMapPin size={14} /> {p.at ? 'Move' : 'Place on the map'}
            </Chip>
            <Chip
              onClick={() => {
                if (asked !== id) return setAsked(id);
                if (photos.length === 1) onClose();
                void removePhoto(id);
              }}
            >
              <TbTrash size={14} /> {asked === id ? 'Remove for good?' : 'Remove'}
            </Chip>
          </div>
        );
      }}
    />
  );
}

/** Saved when left, or with Enter. */
function Caption({ text = '', onSave }: { text?: string; onSave: (text: string | undefined) => void }) {
  const [value, setValue] = useState(text);
  const save = () => {
    const now = value.trim();
    if (now !== text) onSave(now || undefined);
  };
  return (
    <input
      value={value}
      maxLength={PHOTO_LIMITS.caption}
      placeholder="Add a caption"
      aria-label="Caption"
      onChange={(e) => setValue(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
    />
  );
}
