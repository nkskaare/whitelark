// A person's avatar: the symbol they picked on a colour, drawn here in the same colours in every theme, or their picture.
// Without one: a plain figure.
import type { Avatar as Picked, DrawnAvatar } from '@whitelark/core';
import type { IconType } from 'react-icons';
import {
  TbBackpack,
  TbBike,
  TbCampfire,
  TbChristmasTree,
  TbCompass,
  TbDeer,
  TbFeather,
  TbFish,
  TbKayak,
  TbMountain,
  TbParachute,
  TbPaw,
  TbSkiJumping,
  TbSnowboarding,
  TbSnowflake,
  TbTent,
  TbUser,
} from 'react-icons/tb';
import './Avatar.css';

export const SYMBOLS: Record<DrawnAvatar['symbol'], { icon: IconType; label: string }> = {
  mountain: { icon: TbMountain, label: 'Mountain' },
  ski: { icon: TbSkiJumping, label: 'Skier' },
  snowboard: { icon: TbSnowboarding, label: 'Snowboarder' },
  kayak: { icon: TbKayak, label: 'Kayak' },
  paraglider: { icon: TbParachute, label: 'Paraglider' },
  bike: { icon: TbBike, label: 'Bike' },
  backpack: { icon: TbBackpack, label: 'Backpack' },
  tent: { icon: TbTent, label: 'Tent' },
  campfire: { icon: TbCampfire, label: 'Campfire' },
  compass: { icon: TbCompass, label: 'Compass' },
  snowflake: { icon: TbSnowflake, label: 'Snowflake' },
  spruce: { icon: TbChristmasTree, label: 'Spruce' },
  feather: { icon: TbFeather, label: 'Feather' },
  deer: { icon: TbDeer, label: 'Deer' },
  paw: { icon: TbPaw, label: 'Paw' },
  fish: { icon: TbFish, label: 'Fish' },
};

/** Each at least 4.5 to 1 against the white symbol. */
export const COLOURS: Record<DrawnAvatar['colour'], { css: string; label: string }> = {
  red: { css: '#b3261e', label: 'Red' },
  orange: { css: '#b04a00', label: 'Orange' },
  brown: { css: '#6d4c33', label: 'Brown' },
  green: { css: '#2e7031', label: 'Green' },
  teal: { css: '#00706b', label: 'Teal' },
  blue: { css: '#1f5fae', label: 'Blue' },
  purple: { css: '#7a3f9d', label: 'Purple' },
  grey: { css: '#55595e', label: 'Grey' },
};

/** Beside the tag, which says who it is: hidden from screen readers. */
export function Avatar({ avatar }: { avatar?: Picked }) {
  if (avatar && 'picture' in avatar) return <img className="avatar" src={avatar.picture} alt="" />;
  const Icon = avatar ? SYMBOLS[avatar.symbol].icon : TbUser;
  return (
    <span className="avatar" style={{ background: COLOURS[avatar?.colour ?? 'grey'].css }} aria-hidden>
      <Icon />
    </span>
  );
}
