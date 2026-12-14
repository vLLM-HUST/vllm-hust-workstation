import { memo } from "react";

export function BrandMark({ color }: {color: string}) {
  return (
    <svg width="36" height="36" viewBox="0 0 40 40" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="stack" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#71fbe0"/><stop offset="1" stopColor={color}/>
        </linearGradient>
      </defs>
      <path fill="#408df9" d="M2 22l18 10 18-10v6L20 38 2 28z"/>
      <path fill="#22cbd1" d="M2 13l18 10 18-10v6L20 29 2 19z"/>
      <path fill="url(#stack)" fillRule="evenodd" d="M2 10 20 1l18 9-18 10zm10 0 8 4 8-4-8-4z"/>
    </svg>
  );
}

// Deterministic cubic curves keep the server and browser markup identical.
// Both ribbons are decorative and independent of the telemetry charts.
function ribbon(i: number, back: boolean) {
  return back
    ? `M0 ${80+i} C110 ${0+4*i} 168 ${166-2*i} 270 ${98+i} S410 ${-45+2*i} 600 ${121-i}`
    : `M0 ${118-i} C108 ${195-4*i} 166 ${-35+3*i} 270 ${68+1.2*i} S405 ${204-2*i} 600 ${10+2*i}`;
}

export const Signal = memo(function Signal() {
  return (
    <svg className="ws-signal" aria-hidden="true" viewBox="0 0 600 186" fill="none">
      <defs>
        <linearGradient id="wave-front">
          <stop stopColor="#378fff" stopOpacity="0"/><stop offset=".22" stopColor="#4786ff"/>
          <stop offset=".59" stopColor="#42eeda"/><stop offset=".82" stopColor="#3ff3dc"/>
          <stop offset="1" stopColor="#29dcca" stopOpacity="0"/>
        </linearGradient>
        <linearGradient id="wave-back">
          <stop stopColor="#40dccc" stopOpacity="0"/><stop offset=".36" stopColor="#18d9d5"/>
          <stop offset=".74" stopColor="#4388ff"/><stop offset="1" stopColor="#4183fe" stopOpacity="0"/>
        </linearGradient>
        <radialGradient id="wave-node"><stop stopColor="white"/><stop offset=".19" stopColor="#78fff3"/>
          <stop offset=".25" stopColor="#4af2df" stopOpacity=".5"/><stop offset="1" stopColor="#45f2e8" stopOpacity="0"/></radialGradient>
        <pattern id="mesh" width="16" height="16" patternUnits="userSpaceOnUse"><circle cx="8" cy="8" r=".85" fill="#6996c8" opacity=".45"/></pattern>
      </defs>
      <rect width="600" height="186" fill="url(#mesh)"/>
      {[true,false].map(back=><g key={String(back)} stroke={back?"url(#wave-back)":"url(#wave-front)"}>
        {Array.from({length: 31},(_,i)=><path key={i} d={ribbon(i,back)} strokeWidth={i%6===0?1.15:.8}
          opacity={i%6===0?.78:.37} strokeDasharray={i%3===1?"1 3":undefined}/>)}
      </g>)}
      {[[120,93],[204,53],[308,119],[381,36],[465,95],[490,54]].map(([x,y])=>
        <circle key={x} cx={x} cy={y} r={x%2===0?11:7} fill="url(#wave-node)"/>)}
    </svg>
  );
});
