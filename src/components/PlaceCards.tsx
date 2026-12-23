import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { ChevronDown, Clock3, ExternalLink, Globe, MapIcon, MapPin, Maximize, Navigation, Phone, RefreshCw, Star, X } from '../icons';
import { locate, recentPosition, rememberPlaces, seenPlaces, useLocationPreferences } from '../location';
import {
  metresIn, NAVIGATION_APPS, navigationLink, PLACES_MAP_PATH, PLACES_PATH, TRAVEL_MODES, type DistanceUnit, type LocationProblem, type NavigationApp, type Place, type PlaceReply,
  type TravelMode,
} from '../location-contract';
import { WorkspaceRequestError, workspaceRequest } from '../useWorkspace';
import { useCopy, WorkspaceLanguage } from '../workspace-language';
import { LANGUAGE_DETAILS } from '../workspace-contract';
import './calendar.css';
import './places.css';

/** How many photos load by themselves. Each one counts towards the free allowance. */
const PHOTOS = 3;
const photos = new Map<string, Promise<string | null>>();
const travelNames: Record<TravelMode, string> = { driving: 'By car', walking: 'On foot', cycling: 'By bike', transit: 'Public transport' };
export const locationProblems: Record<LocationProblem, string> = {
  off: 'Location Services are off. Turn them on in Settings → Privacy, or name a town or postcode.',
  denied: 'This site isn’t allowed to use your location. Check your browser settings, or name a town or postcode.',
  unavailable: 'Your location couldn’t be found. Name a town or postcode instead.', timeout: 'Your location couldn’t be found. Name a town or postcode instead.',
};

function loadPhoto(name: string) {
  let request = photos.get(name);
  if (!request) {
    request = workspaceRequest<{ url: string | null }>(PLACES_PATH + '/photo', 'POST', { name }).then(({ url }) => url, () => null);
    photos.set(name, request);
  }
  return request;
}

export function usePlaceText() {
  const t = useCopy();
  const { locale } = LANGUAGE_DETAILS[useContext(WorkspaceLanguage)];
  const number = (value: number, options?: Intl.NumberFormatOptions) => new Intl.NumberFormat(locale, options).format(value);
  const money = (value: number, currency: string) => number(value, { style: 'currency', currency, maximumFractionDigits: 0 });
  return {
    t, number,
    distance(metres: number, unit: DistanceUnit) {
      if (unit === 'kilometres' && metres < 1000) return number(Math.max(10, Math.round(metres / 10) * 10), { style: 'unit', unit: 'meter' });
      const value = metres / metresIn(unit);
      return number(Math.max(.1, value), { style: 'unit', unit: unit === 'miles' ? 'mile' : 'kilometer', unitDisplay: unit === 'miles' ? 'long' : 'short', maximumFractionDigits: value < 10 ? 1 : 0 });
    },
    open(open: NonNullable<Place['open']>) {
      if (open.always) return t('Open 24 hours');
      if (open.now) return open.until ? t('Open until {time}').replace('{time}', open.until) : t('Open now');
      return open.opens ? t('Closed. Opens at {time}').replace('{time}', open.opens) : t('Closed');
    },
    price({ price, priceRange }: Place) {
      if (price) {
        const symbol = priceRange ? new Intl.NumberFormat('en-GB', { style: 'currency', currency: priceRange.currency }).formatToParts(0).find(({ type }) => type === 'currency')!.value : '£';
        return symbol.length === 1 ? symbol.repeat(price) : `${price}/4`;
      }
    },
    range(range: NonNullable<Place['priceRange']>) {
      const [from, to] = [range.from, range.to].map((value) => value === undefined ? '' : money(value, range.currency));
      return from && to ? `${from}–${to}` : from ? `${from}+` : `≤ ${to}`;
    },
  };
}

export function PlaceReplies({ items, message, mapKey }: { items: PlaceReply[]; message?: string; mapKey?: string }) {
  const [shown, setShown] = useState(() => items.some(({ places }) => places) ? items : message && seenPlaces(message) || items);
  return <div className="place-replies">{shown.map((item, index) => <PlaceResults key={index} item={item} mapKey={mapKey} onLoad={(loaded) => {
    const next = shown.map((entry, position) => position === index ? loaded : entry);
    setShown(next);
    if (message) rememberPlaces(message, next);
  }} />)}</div>;
}

function PlaceResults({ item, mapKey, onLoad }: { item: PlaceReply; mapKey?: string; onLoad: (item: PlaceReply) => void }) {
  const text = usePlaceText();
  const { t } = text;
  const { unit } = useLocationPreferences();
  const { search, area, places } = item;
  const [mapOpen, setMapOpen] = useState(false);
  const [selected, setSelected] = useState<number>();
  const list = useRef<HTMLOListElement>(null);
  const { filters } = search;
  const facts = [
    places?.some(({ distance }) => distance !== undefined) && t('within {distance}').replace('{distance}', text.distance(search.radius, unit)),
    filters.minRating && `★ ${text.number(filters.minRating)}+`, filters.minReviews && t('{count}+ reviews').replace('{count}', text.number(filters.minReviews)),
    filters.maxPrice && `≤ ${'£'.repeat(filters.maxPrice)}`, filters.maxPerPerson && `≤ ${text.number(filters.maxPerPerson, { style: 'currency', currency: 'GBP', maximumFractionDigits: 0 })}`,
    filters.openNow && t('Open now'), filters.openAt && t('Open at {time}').replace('{time}', filters.openAt.slice(11)),
    filters.openUntil && t('Open until {time}').replace('{time}', filters.openUntil), filters.accessible && t('Wheelchair accessible'),
  ].filter(Boolean);
  const choose = useCallback((index: number) => {
    setSelected(index);
    const card = list.current?.children[index];
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.hasAttribute('data-reduce-motion');
    card?.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'nearest', inline: 'center' });
  }, []);

  return <section className="places" aria-label={t('Places')}>
    <header>
      <p><MapPin size={16} aria-hidden="true" /><span><strong>{area ? t('Around {place}').replace('{place}', area) : t('Near you')}</strong>{facts.length > 0 && <small>{facts.join(' · ')}</small>}</span></p>
      {mapKey && item.provider === 'google' && places && places.length > 0 && <button type="button" className="places-toggle" aria-pressed={mapOpen} onClick={() => setMapOpen(!mapOpen)}>
        <MapIcon size={16} aria-hidden="true" />{t(mapOpen ? 'Hide map' : 'Show map')}</button>}
    </header>
    {places ? <>
      {mapOpen && mapKey && <PlacesMap places={places} apiKey={mapKey} selected={selected} onSelect={choose} around={!search.near} mode={item.directions?.mode} />}
      <ol ref={list} data-single={places.length === 1 || undefined}>{places.map((place, index) => <PlaceCard key={place.id} place={place} index={index} current={mapOpen && selected === index} mode={item.directions?.mode}
        open={places.length === 1} onSelect={mapOpen ? () => setSelected(index) : undefined} />)}</ol>
      {places.length === 0 && <p className="places-note">{t('These places no longer match the search.')}</p>}
      <footer>
        {item.limited && <p>{t(item.limited === 'allowance' ? 'Today’s free Google searches are used up, so these places come from OpenStreetMap, without ratings.' : 'OpenStreetMap has no ratings, reviews or prices.')}</p>}
        <p>{places.some(({ distance }) => distance !== undefined) && <>{t(item.approximate ? 'Your position is approximate. Distances are in a straight line.' : 'Distances are in a straight line.')} </>}
          {item.provider === 'google' ? <span className="places-source" translate="no">Google Maps</span>
            : <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" translate="no">© OpenStreetMap contributors</a>}</p>
      </footer>
    </> : <ShowAgain item={item} onLoad={onLoad} />}
  </section>;
}

/** After a reload only the search is known. The places are fetched again when the member wants to see them. */
function ShowAgain({ item, onLoad }: { item: PlaceReply; onLoad: (item: PlaceReply) => void }) {
  const t = useCopy();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  async function load() {
    setBusy(true);
    setProblem('');
    try {
      const position = item.search.near ? undefined : await locate();
      if (position && 'problem' in position) { setProblem(locationProblems[position.problem]); return; }
      const { places, provider, limited } = await workspaceRequest<Pick<PlaceReply, 'places' | 'provider' | 'limited'>>(PLACES_PATH + '/repeat', 'POST',
        { search: item.search, ids: item.ids, position, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
      const { limited: _, ...rest } = item;
      onLoad({ ...rest, places, provider, ...(limited && { limited }) });
    } catch (error) {
      setProblem(new WorkspaceRequestError(error instanceof WorkspaceRequestError ? error.code : 'places_unavailable').message);
    } finally { setBusy(false); }
  }
  return <div className="places-again">
    <button type="button" className="calendar-button" disabled={busy} onClick={() => void load()}><RefreshCw size={15} aria-hidden="true" className={busy ? 'is-spinning' : undefined} />{t('Show these places again')}</button>
    <p role={problem ? 'alert' : undefined}>{t(problem || 'Details of places aren’t stored in your chats.')}</p>
  </div>;
}

function Photo({ photo, load }: { photo: NonNullable<Place['photo']>; load: boolean }) {
  const [url, setUrl] = useState<string | null>();
  useEffect(() => {
    if (!load) return;
    let closed = false;
    void loadPhoto(photo.name).then((value) => { if (!closed) setUrl(value); });
    return () => { closed = true; };
  }, [photo.name, load]);
  return <span className="place-photo" aria-hidden="true">{url ? <img src={url} alt="" referrerPolicy="no-referrer" onError={() => setUrl(null)} /> : <MapPin size={22} />}</span>;
}

function PlaceCard({ place, index, current, mode: asked, open: expanded, onSelect }: { place: Place; index: number; current: boolean; mode?: TravelMode; open: boolean; onSelect?: () => void }) {
  const text = usePlaceText();
  const { t } = text;
  const { unit, navigation } = useLocationPreferences();
  const [open, setOpen] = useState(expanded);
  const [mode, setMode] = useState(asked);
  const price = text.price(place);
  const kind = place.category && place.category[0].toUpperCase() + place.category.slice(1);
  const link = (app: NavigationApp) => ({ href: navigationLink(place, app, mode), target: '_blank', rel: 'noreferrer' });
  return <li className="place-card" data-current={current || undefined} data-photo={Boolean(place.photo) || undefined} onClick={onSelect}>
    {place.photo && <Photo photo={place.photo} load={index < PHOTOS || open} />}
    <div className="place-main">
      <h4><span className="place-number">{index + 1}</span>{place.name}</h4>
      <p className="place-facts">
        {place.rating !== undefined && <span className="place-rating"><Star size={14} weight="fill" fill="currentColor" aria-hidden="true" /><span className="visually-hidden">{t('Rating')}: </span><strong>{text.number(place.rating, { minimumFractionDigits: 1 })}</strong> <span className="visually-hidden">{t('Reviews')}: </span>({text.number(place.reviews!)})</span>}
        {kind && <span>{kind}</span>}{price && <span>{price}</span>}
      </p>
      <p className="place-facts">
        {place.distance !== undefined && <span>{text.distance(place.distance, unit)}</span>}
        {place.open && <span data-open={place.open.now}>{text.open(place.open)}</span>}
      </p>
      {open && <div className="place-details">
        {place.address && <p><MapPin size={15} aria-hidden="true" /><span>{place.address}</span></p>}
        {place.phone && <p><Phone size={15} aria-hidden="true" /><bdi dir="ltr">{place.phone}</bdi></p>}
        {place.hours ? <div><Clock3 size={15} aria-hidden="true" /><ul>{place.hours.map((line) => <li key={line}>{line}</li>)}</ul></div>
          : !place.open && <p><Clock3 size={15} aria-hidden="true" /><span>{t('Opening hours aren’t available.')}</span></p>}
        {place.priceRange && <p><span className="place-label">{t('Price range')}</span><span>{text.range(place.priceRange)}</span></p>}
        {place.accessible !== undefined && <p><span className="place-label">{t('Wheelchair access')}</span><span>{t(place.accessible ? 'Yes' : 'No')}</span></p>}
        <div className="place-travel" role="group" aria-label={t('Directions')}>
          <select aria-label={t('How you travel')} value={mode ?? ''} onChange={(event) => setMode((event.currentTarget.value || undefined) as TravelMode | undefined)}>
            <option value="">{t('Any way')}</option>{TRAVEL_MODES.map((name) => <option key={name} value={name}>{t(travelNames[name])}</option>)}</select>
          {(Object.keys(NAVIGATION_APPS) as NavigationApp[]).map((app) => <a key={app} {...link(app)}>{NAVIGATION_APPS[app]}</a>)}
        </div>
        <p className="place-origin"><a href={place.link} target="_blank" rel="noreferrer">{t(place.provider === 'google' ? 'Open in Google Maps' : 'Open in OpenStreetMap')}<ExternalLink size={13} aria-hidden="true" /></a>
          {place.photo?.author && <span>{t('Photo')}: {place.photo.authorLink ? <a href={place.photo.authorLink} target="_blank" rel="noreferrer">{place.photo.author}</a> : place.photo.author}</span>}</p>
      </div>}
      <div className="place-actions">
        <a className="calendar-button is-primary" {...link(navigation)}><Navigation size={15} aria-hidden="true" />{t('Directions')}</a>
        {place.website && <a className="calendar-button" href={place.website} target="_blank" rel="noreferrer"><Globe size={15} aria-hidden="true" />{t('Website')}</a>}
        {place.phone && <a className="calendar-button" href={'tel:' + place.phone.replace(/[^\d+]/gu, '')}><Phone size={15} aria-hidden="true" />{t('Call')}</a>}
        <button type="button" className="place-more" aria-expanded={open} aria-label={`${t(open ? 'Less' : 'More')}: ${place.name}`} title={t(open ? 'Less' : 'More')} onClick={() => setOpen(!open)}><ChevronDown size={18} aria-hidden="true" /></button>
      </div>
    </div>
  </li>;
}

type MapProps = { places: Place[]; apiKey: string; selected?: number; onSelect: (index: number) => void; around: boolean; mode?: TravelMode };
/** Google's map in a frame of its own, so its script never runs next to chats. It starts only when the member opens it. */
function PlacesMap({ places, apiKey, selected, onSelect, around, mode }: MapProps) {
  const t = useCopy();
  const language = useContext(WorkspaceLanguage);
  const { navigation } = useLocationPreferences();
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [state, setState] = useState<'loading' | 'drawn' | 'failed'>('loading');
  const [full, setFull] = useState(false);
  const tell = (message: object) => frame.current?.contentWindow?.postMessage(message, '*');
  const start = useRef<() => void>(undefined);
  useEffect(() => {
    start.current = () => {
      const user = around ? recentPosition() : undefined;
      tell({ type: 'places', key: apiKey, language: LANGUAGE_DETAILS[language].locale, dark: getComputedStyle(document.documentElement).colorScheme === 'dark', selected,
        places: places.map(({ name, latitude, longitude }) => ({ name, lat: latitude, lng: longitude })), ...(user && { user: { lat: user.latitude, lng: user.longitude, label: t('Your location') } }) });
    };
  });
  useEffect(() => {
    const receive = ({ source, data }: MessageEvent) => {
      if (!frame.current || source !== frame.current.contentWindow) return;
      if (data?.type === 'ready') start.current?.();
      if (data?.type === 'drawn' || data?.type === 'failed') setState(data.type);
      if (data?.type === 'select' && Number.isInteger(data.index)) onSelect(data.index);
    };
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [onSelect]);
  useEffect(() => { if (selected !== undefined) tell({ type: 'select', index: selected }); }, [selected]);
  // The top layer keeps the frame where it is in the page, so the map isn't loaded a second time.
  useEffect(() => {
    const element = box.current;
    if (!element || !full) return;
    element.popover = 'manual';
    element.showPopover();
    const leave = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); setFull(false); } };
    window.addEventListener('keydown', leave, true);
    return () => { window.removeEventListener('keydown', leave, true); element.hidePopover(); element.removeAttribute('popover'); };
  }, [full]);
  const place = selected === undefined ? undefined : places[selected];
  return <div className="places-map" ref={box} data-full={full || undefined}>
    <iframe ref={frame} src={PLACES_MAP_PATH} title={t('Map of the places')} sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox" hidden={state === 'failed'} />
    {state !== 'drawn' && <p role="status">{t(state === 'failed' ? 'The map couldn’t be loaded. The list still works.' : 'Loading map…')}</p>}
    {state === 'drawn' && <button type="button" className="places-full" aria-label={t(full ? 'Close full screen' : 'Full screen')} title={t(full ? 'Close full screen' : 'Full screen')} onClick={() => setFull(!full)}>
      {full ? <X size={19} aria-hidden="true" /> : <Maximize size={17} aria-hidden="true" />}</button>}
    {full && place && <div className="places-picked"><strong>{selected! + 1}. {place.name}</strong>
      <a className="calendar-button is-primary" href={navigationLink(place, navigation, mode)} target="_blank" rel="noreferrer"><Navigation size={15} aria-hidden="true" />{t('Directions')}</a></div>}
  </div>;
}
