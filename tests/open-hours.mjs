// Use a seven-day schedule with the one-minute break at least six hours from test time.
export function openHours(){
 const hour=Number(new Intl.DateTimeFormat('en-US',{timeZone:'America/Sao_Paulo',hour:'2-digit',hourCycle:'h23'}).format(new Date()));
 const atNoon=hour<6||hour>=18;
 return {scheduleEnabled:true,schedule:Array.from({length:7},()=>({enabled:true,open:atNoon?'12:00':'00:00',close:atNoon?'11:59':'23:59'}))};
}
