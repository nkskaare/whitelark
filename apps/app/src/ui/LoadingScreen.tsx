// The loading screen: the icon fades in with the name under it. Shown while the first data loads (App's early
// return); once the app is ready, App renders it once more with `done`, and it fades out over the map and goes away.
import { useState } from 'react';
import icon from '../../icon.svg?url';
import './LoadingScreen.css';

export function LoadingScreen({ done = false }: { done?: boolean }) {
  const [gone, setGone] = useState(false);
  if (gone) return null;
  return (
    <div
      className={done ? 'loading-screen done' : 'loading-screen'}
      role="status"
      aria-label="Loading Whitelark"
      onAnimationEnd={(e) => {
        if (done && e.target === e.currentTarget) setGone(true);
      }}
    >
      <img className="loading-logo" src={icon} alt="" />
      <div className="loading-name">Whitelark</div>
    </div>
  );
}
