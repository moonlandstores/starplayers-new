// Lightweight Web Audio soundscape. The noise buffer is generated once per session.
export function createPatangAudio() {
  let ctx, master, noise, phase, phraseGain, nextPhrase = 0;
  let enabled = true;
  try { enabled = localStorage.getItem("patang.sound") !== "off"; } catch {}
  const audible = () => enabled && !document.hidden && ctx?.state === "running";
  function unlock() {
    if (!enabled || document.hidden) return;
    try {
      if (!ctx) {
        const Audio = window.AudioContext || window.webkitAudioContext;
        if (!Audio) return;
        ctx = new Audio({latencyHint:"interactive"});
        master = ctx.createGain(); master.gain.value = .52; master.connect(ctx.destination);
        noise = ctx.createBuffer(1,ctx.sampleRate*2,ctx.sampleRate);
        const samples=noise.getChannelData(0);
        for(let i=0;i<samples.length;i++) samples[i]=Math.random()*2-1;
        ctx.onstatechange = sync;
      }
      if(ctx.state !== "running") ctx.resume().then(sync).catch(()=>{});
      else sync();
    } catch {}
  }
  function tone(from,to,length,level,delay=0,type="sine",output=master) {
    if(!audible()) return;
    const osc=ctx.createOscillator(), gain=ctx.createGain(), t=ctx.currentTime+delay;
    osc.type=type; osc.frequency.setValueAtTime(from,t); osc.frequency.exponentialRampToValueAtTime(to,t+length);
    gain.gain.setValueAtTime(.0001,t);gain.gain.exponentialRampToValueAtTime(level,t+.009);
    gain.gain.exponentialRampToValueAtTime(.0001,t+length);
    osc.connect(gain);gain.connect(output);osc.start(t);osc.stop(t+length+.01);
    osc.onended=()=>{osc.disconnect();gain.disconnect();};
  }
  function gust(from,to,length,level,delay=0) {
    if(!audible())return;
    const src=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),gain=ctx.createGain(),t=ctx.currentTime+delay;
    src.buffer=noise;filter.type="bandpass";filter.Q.value=.85;
    filter.frequency.setValueAtTime(from,t);filter.frequency.exponentialRampToValueAtTime(to,t+length);
    gain.gain.setValueAtTime(.0001,t);gain.gain.exponentialRampToValueAtTime(level,t+.008);
    gain.gain.exponentialRampToValueAtTime(.0001,t+length);
    src.connect(filter);filter.connect(gain);gain.connect(master);
    src.start(t);src.stop(t+length);src.onended=()=>{src.disconnect();filter.disconnect();gain.disconnect();};
  }
  function play(name) {
    if(name==="tap")tone(480,320,.045,.09);
    if(name==="bet"){tone(540,670,.09,.08);tone(760,840,.12,.075,.066);}
    if(name==="cancel")tone(430,260,.12,.09);
    if(name==="cash"){tone(660,880,.14,.11);tone(990,1320,.21,.08,.09);}
    if(name==="cut"){gust(4200,720,.065,.9);tone(1150,220,.1,.14,0,"triangle");gust(1800,210,.83,.48,.065);}
    if(name==="error")tone(200,140,.10,.06);
  }
  function stopPhrase(){
    if (phraseGain) phraseGain.disconnect();
    phraseGain = null;
    nextPhrase = 0;
  }
  function sync(){
    if (!audible() || phase !== "flying") {stopPhrase();return;}
    if (ctx.currentTime < nextPhrase) return;
    if (!phraseGain) {
      phraseGain = ctx.createGain();
      phraseGain.connect(master);
    }
    // A short ascending kite call with a falling answer and room between phrases.
    for (const [delay,hz] of [[0,587.33],[.18,739.99],[.41,880],[.82,659.25]]) {
      tone(hz*1.006,hz,.33,.074,delay,"sine",phraseGain);
      tone(hz*2,hz*2,.085,.015,delay,"triangle",phraseGain);
    }
    nextPhrase = ctx.currentTime + 4.8;
  }
  function round(next,elapsedMs,changed){
    phase=next;sync();if(changed)play(next);
  }
  function toggle(){
    enabled=!enabled;
    try{localStorage.setItem("patang.sound",enabled?"on":"off");}catch{}
    if(enabled){if(master)master.gain.value=.52;unlock();play("tap");}
    else{if(master)master.gain.value=0;stopPhrase();}
    return enabled;
  }
  function close(){
    stopPhrase();if(ctx){ctx.onstatechange=null;ctx.close().catch(()=>{});}ctx=master=noise=null;phase=null;
  }
  return {get enabled(){return enabled;},unlock,toggle,play,round,sync,close};
}
