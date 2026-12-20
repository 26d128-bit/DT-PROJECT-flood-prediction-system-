import React from 'react';
import { Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudRain, Sun } from 'lucide-react';
import { WEATHER_CODE_LABELS } from '../data/locations';

interface WeatherIconProps {
  code: number;
  className?: string;
}

export const WeatherIcon: React.FC<WeatherIconProps> = ({ code, className = 'h-5 w-5' }) => {
  const group = WEATHER_CODE_LABELS[code]?.group || 'cloud';
  switch (group) {
    case 'clear':
      return <Sun className={className} />;
    case 'fog':
      return <CloudFog className={className} />;
    case 'drizzle':
      return <CloudDrizzle className={className} />;
    case 'rain':
      return <CloudRain className={className} />;
    case 'storm':
      return <CloudLightning className={className} />;
    default:
      return <Cloud className={className} />;
  }
};
