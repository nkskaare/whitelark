// The user's own words about a route of theirs, on its card. Kept with the route, and where sharing it starts from.
import { useState } from 'react';
import { TbCheck, TbPencil } from 'react-icons/tb';
import { ROUTE_DESCRIPTION } from '@whitelark/core';
import { Button, Chip } from '../ui/Button';
import './RouteAbout.css';

export function RouteAbout({ text = '', onChange }: { text?: string; onChange: (text: string | undefined) => void }) {
  const [writing, setWriting] = useState(false);
  if (!writing && !text)
    return (
      <div className="route-about">
        <Chip onClick={() => setWriting(true)}>
          <TbPencil size={14} /> Describe this route
        </Chip>
      </div>
    );
  return (
    <section className="route-about">
      <h3>
        About this route
        <Button
          small
          icon={writing ? TbCheck : TbPencil}
          label={writing ? 'Done' : 'Change the description'}
          onClick={() => {
            if (writing && text !== text.trim()) onChange(text.trim() || undefined);
            setWriting(!writing);
          }}
        />
      </h3>
      {writing ? (
        <textarea
          autoFocus
          rows={8}
          maxLength={ROUTE_DESCRIPTION}
          aria-label="About this route"
          placeholder="Where to park, the way up, the way down, what to look out for"
          value={text}
          onChange={(e) => onChange(e.target.value || undefined)}
        />
      ) : (
        <p>{text}</p>
      )}
    </section>
  );
}
