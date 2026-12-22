export const drawDuration = count=>480+(count-1)*102;
export const playDuration = hasCardInfo=>hasCardInfo ? 1205 : 720;

export function shuffleTiming(count,reduced=false) {
  const pause = reduced ? 0 : 320;
  const gatherDuration = reduced ? 100 : 260;
  const dealStart = reduced ? 165 : 420;
  const dealGap = reduced ? 18 : 60;
  const dealDuration = reduced ? 90 : 230;
  const duration = count ? pause+dealStart+(count-1)*dealGap+dealDuration : 0;
  return {pause,gatherDuration,dealStart,dealGap,dealDuration,duration};
}

export function spinTiming(kind) {
  const closeAt = 1030;
  const start = kind==="reroll" ? 440 : closeAt+360;
  return {closeAt,start,duration:kind==="peek" ? 2095 : start+1450};
}

export function shotTiming(remote,count,hit,self) {
  const delay = remote ? 620 : 490;
  const firstShot = 1080;
  const shotInterval = 650;
  const lastShot = firstShot+shotInterval*(count-1);
  const returnAt = lastShot+500+(hit ? 240 : 0);
  const end = self && hit ? delay+lastShot+960 : delay*2+returnAt+810;
  return {delay,firstShot,shotInterval,lastShot,returnAt,end};
}

export function frameDuration({kind,state,count,hit,target}) {
  switch (kind) {
    case "deal": return drawDuration(7);
    case "draw": case "steal": return drawDuration(1);
    case "play": case "discard": return playDuration(true);
    case "shuffle": return shuffleTiming(state.players.reduce((n,p)=>n+(p.alive ? p.hand.length : 0),0)).duration;
    case "shoot": return shotTiming(true,count,hit,state.current===target).end;
    case "load": case "peek": case "reroll": return spinTiming(kind).duration;
    default: throw new Error(`Unknown animation: ${kind}`);
  }
}
