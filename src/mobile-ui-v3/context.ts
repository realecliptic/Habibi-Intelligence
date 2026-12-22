import { createContext, useContext } from 'react';

/** True inside the installed iPhone, iPad and Android app. Browser tabs and desktop installs leave it false. */
export const MobileUI = createContext(false);

export function useIsMobileUI() {
  return useContext(MobileUI);
}

export function motionReduced() {
  return document.documentElement.hasAttribute('data-reduce-motion') ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
