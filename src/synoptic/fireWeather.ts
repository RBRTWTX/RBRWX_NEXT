import type {Payload,Product} from './model';

// SPC publishes wind/relative-humidity and dry-thunderstorm outlooks as
// separate official layers. Keep them within one RBRWX scene and preserve
// their native NOAA colors, geometry, validity, and legends.
export type FireWeatherDay = 1|2;
export const FIRE_WEATHER_SOURCE = 'https://mapservices.weather.noaa.gov/vector/rest/services/fire_weather/SPC_firewx/MapServer';

export function selectFireWeatherProduct(product:Product,day:FireWeatherDay):Product {
 if(product.id!=='spc-fire')throw Error('Fire weather selector requires SPC Fire Weather Outlook');
 if(day!==1&&day!==2)throw Error('Only SPC Fire Weather Outlook Days 1 and 2 are supported');
 return {...product,service:FIRE_WEATHER_SOURCE,match:`^Day ${day} Outlook(?: Dry Thunderstorm)?$`,ageMinutes:day*1440};
}

export function normalizeFireWeatherPayload(payload:Payload,day:FireWeatherDay):Payload {
 if(day!==1&&day!==2)throw Error('Unsupported SPC fire weather day');
 if(!payload.data)return {...payload,timeLabel:`SPC FIRE DAY ${day}`,note:`SPC Fire Weather Day ${day} · official data unavailable`};
 const features=payload.data.features.flatMap(feature=>{
  const properties=feature.properties??{};
  const category=Number(properties.DN??properties.dn);
  const dry=/Dry Thunderstorm/i.test(String(properties._layer??''));
  const valid=dry?(category===5||category===8):(category===5||category===8||category===10);
  if(!valid||!feature.geometry)return [];
  const label=dry?(category===5?'Isolated Dry Thunderstorms':'Scattered Dry Thunderstorms'):
   category===5?'Elevated':category===8?'Critical':'Extremely Critical';
  return [{...feature,properties:{...properties,_label:label}}];
 });
 return {...payload,data:{...payload.data,features},timeLabel:`SPC FIRE DAY ${day}`,
  note:features.length
   ?`NOAA/SPC Day ${day} Fire Weather Outlook · ${features.length} published risk polygons · wind/humidity and dry thunderstorm categories`
   :`NOAA/SPC Day ${day} Fire Weather Outlook · no published risk polygons`};
}
