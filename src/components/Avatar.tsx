import { useState } from 'react';
import { UserRound } from '../icons';

/** First and last initials. An email address stands in for a name when that is all Google gave us. */
export function initialsOf(name?: string | null) {
  const words = (name ?? '').split('@')[0].split(/[\s._-]+/u).map((word) => word.match(/\p{L}|\p{N}/u)?.[0]).filter(Boolean);
  return (words.length > 1 ? words[0]! + words.at(-1)! : words[0] ?? '').toLocaleUpperCase();
}

/**
 * The installed app's profile picture: the Google picture when there is one, then the person's initials, then a silhouette.
 * The initials wait a moment while a picture loads, so a normal load never flashes them first.
 */
export function Avatar({ name, picture, className = '' }: { name?: string | null; picture?: string | null; className?: string }) {
  const [state, setState] = useState<{ picture?: string | null; result: 'loaded' | 'failed' }>();
  // A new picture address starts again instead of inheriting the last result.
  const result = state?.picture === picture ? state?.result : undefined;
  const initials = initialsOf(name);
  const showPicture = Boolean(picture) && result !== 'failed';
  return <span className={`avatar ${className}`} data-state={showPicture ? result ?? 'loading' : 'fallback'} aria-hidden="true">
    {result !== 'loaded' && <span className="avatar-fallback">{initials || <UserRound size={20} weight="fill" />}</span>}
    {showPicture && <img key={picture} src={picture!} alt="" referrerPolicy="no-referrer" decoding="async"
      ref={(image) => { if (image?.complete && image.naturalWidth && result !== 'loaded') setState({ picture, result: 'loaded' }); }}
      onLoad={() => setState({ picture, result: 'loaded' })} onError={() => setState({ picture, result: 'failed' })} />}
  </span>;
}
