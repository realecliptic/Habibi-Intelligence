import { createContext, useContext } from 'react';

/** True inside the installed iPhone, iPad and Android app. Browser tabs and desktop installs leave it false. */
export const MobileUI = createContext(false);

export function useIsMobileUI() {
  return useContext(MobileUI);
}

/** 1 where text runs left to right, -1 where it runs right to left. Sideways gestures multiply by it. */
export function readingDirection() {
  return document.documentElement.dir === 'rtl' ? -1 : 1;
}

export function motionReduced() {
  return document.documentElement.hasAttribute('data-reduce-motion') ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
