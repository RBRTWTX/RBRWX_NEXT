import type {Payload,Product} from './model';

// The existing RBRWX vector pipeline ingests NOAA ArcGIS GeoJSON. One distinct
// WPC Excessive Rainfall Outlook scene selects its published Day 1/2/3 layer.
// The display is a flood-guidance exceedance risk, not forecast rainfall totals.
export type EroDay = 1|2|3;
export const ERO_SOURCE = 'https://mapservices.weather.noaa.gov/vector/rest/services/hazards/wpc_precip_hazards/MapServer';
export const ERO_RISKS: Readonly<Record<number,string>> = {
  1:'Marginal (at least 5%)',
  2:'Slight (at least 15%)',
  3:'Moderate (at least 40%)',
  4:'High (at least 70%)',
};

export function selectEroProduct(product:Product,day:EroDay):Product {
  if(product.id!=='wpc-ero')throw Error('Excessive rainfall selector requires WPC ERO');
  if(day!==1&&day!==2&&day!==3)throw Error('Only WPC excessive rainfall Days 1–3 are supported');
  return {
    ...product,
    service:ERO_SOURCE,
    match:`^Excessive Rainfall Day ${day}$`,
    // Day-specific staleness limit. The upstream per-polygon End Time still
    // takes precedence when published by NOAA.
    ageMinutes:day*1440,
  };
}

export function normalizeEroPayload(payload:Payload,day:EroDay):Payload {
  if(day!==1&&day!==2&&day!==3)throw Error('Unsupported WPC ERO day');
  if(!payload.data)return {...payload,timeLabel:`WPC DAY ${day}`,note:`WPC Day ${day} excessive rainfall risk · data unavailable`};
  const features=payload.data.features.filter(feature=>{
    const category=Number(feature.properties?.DN??feature.properties?.dn);
    return Number.isInteger(category)&&category>=1&&category<=4&&feature.geometry!==null;
  }).map(feature=>{
    const category=Number(feature.properties?.DN??feature.properties?.dn);
    return {...feature,properties:{...feature.properties,_label:ERO_RISKS[category]}};
  });
  const utc=(stamp:number)=>new Date(stamp).toISOString().slice(0,16).replace('T',' ')+'Z';
  const times=payload.time!==null&&payload.expires!==null&&Number.isFinite(payload.time)&&Number.isFinite(payload.expires)
    ?` · Valid ${utc(payload.time)} to ${utc(payload.expires)}`:'';
  const issued=Number((features[0]?.properties as Record<string, unknown> | null | undefined)?._issue);
  const issuance=Number.isFinite(issued)&&issued>1e12?` · Issued ${utc(issued)}`:'';
  return {
    ...payload,
    data:{...payload.data,features},
    timeLabel:`WPC DAY ${day}`,
    note:features.length
      ?`NOAA/WPC Day ${day} Excessive Rainfall Outlook · risk of rainfall exceeding flash-flood guidance within 25 miles, not a rainfall amount${times}${issuance}`
      :`NOAA/WPC Day ${day} Excessive Rainfall Outlook · no published risk polygons; not a rainfall amount${times}${issuance}`,
  };
}
