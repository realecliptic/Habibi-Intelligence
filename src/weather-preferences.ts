import { GRANTHAM, isWeatherLocation, type WeatherPreferences } from './weather-contract';

const key = 'habibi-weather-preferences';
const defaults: WeatherPreferences = { unit: 'celsius', location: GRANTHAM };

export function getWeatherPreferences(): WeatherPreferences {
  try {
    const stored: Partial<WeatherPreferences> | null = JSON.parse(localStorage.getItem(key) ?? 'null');
    return {
      unit: stored?.unit === 'fahrenheit' ? 'fahrenheit' : 'celsius',
      location: isWeatherLocation(stored?.location) ? stored.location : GRANTHAM,
    };
  } catch {
    return defaults;
  }
}

export function saveWeatherPreferences(preferences: WeatherPreferences) {
  try {
    localStorage.setItem(key, JSON.stringify(preferences));
  } catch {
    // The widget can still use the preferences for the current page.
  }
}
