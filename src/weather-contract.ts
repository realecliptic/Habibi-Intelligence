export const WEATHER_PATH = '/api/weather';
export const WEATHER_LOCATIONS_PATH = '/api/weather/locations';
export const WEATHER_REFRESH_MS = 5 * 60 * 1000;

export interface WeatherLocation {
  name: string;
  detail: string;
  latitude: number;
  longitude: number;
}

export interface WeatherPreferences {
  unit: 'celsius' | 'fahrenheit';
  location: WeatherLocation;
}

export const GRANTHAM: WeatherLocation = { name: 'Grantham', detail: 'Lincolnshire, UK', latitude: 52.91149, longitude: -0.64184 };

export function isWeatherLocation(value: unknown): value is WeatherLocation {
  if (!value || typeof value !== 'object') return false;
  const { name, detail, latitude, longitude } = value as Partial<WeatherLocation>;
  return typeof name === 'string' && name.length > 0 && name.length <= 100 && typeof detail === 'string' && detail.length <= 160 &&
    typeof latitude === 'number' && Math.abs(latitude) <= 90 && typeof longitude === 'number' && Math.abs(longitude) <= 180;
}

export interface WeatherReport {
  current: {
    time: string;
    temperature: number;
    feelsLike: number | null;
    humidity: number | null;
    code: number | null;
    isDay: boolean;
    windSpeed: number | null;
    windDirection: number | null;
    windGusts: number | null;
    precipitation: number | null;
    uvIndex: number | null;
  };
  days: {
    date: string;
    code: number | null;
    high: number | null;
    low: number | null;
    precipitationChance: number | null;
    sunrise: string | null;
    sunset: string | null;
    uvMax: number | null;
  }[];
  airQuality: {
    time: string;
    europeanAqi: number | null;
    pm25: number | null;
    pm10: number | null;
  } | null;
}
