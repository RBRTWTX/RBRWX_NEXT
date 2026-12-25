/** Standard NWS wind chill / heat index from 2-m temperature, 2-m RH and 10-m wind.
 * NWS thresholds deliberately leave ordinary conditions equal to air temperature. */
export function feelsLikeF(temperatureF:number,relativeHumidity:number,windMph:number):number{
 if(![temperatureF,relativeHumidity,windMph].every(Number.isFinite)||relativeHumidity<0||relativeHumidity>100||windMph<0)return NaN;
 if(temperatureF<=50&&windMph>3){const power=windMph**.16;return 35.74+.6215*temperatureF-35.75*power+.4275*temperatureF*power;}
 if(temperatureF<80)return temperatureF;
 const simple=.5*(temperatureF+61+(temperatureF-68)*1.2+relativeHumidity*.094);
 if((simple+temperatureF)/2<80)return temperatureF;
 let result=-42.379+2.04901523*temperatureF+10.14333127*relativeHumidity-.22475541*temperatureF*relativeHumidity-.00683783*temperatureF**2-.05481717*relativeHumidity**2+.00122874*temperatureF**2*relativeHumidity+.00085282*temperatureF*relativeHumidity**2-.00000199*temperatureF**2*relativeHumidity**2;
 if(relativeHumidity<13&&temperatureF>=80&&temperatureF<=112)result-=((13-relativeHumidity)/4)*Math.sqrt(Math.max(0,(17-Math.abs(temperatureF-95))/17));
 if(relativeHumidity>85&&temperatureF>=80&&temperatureF<=87)result+=((relativeHumidity-85)/10)*((87-temperatureF)/5);
 return result;
}
