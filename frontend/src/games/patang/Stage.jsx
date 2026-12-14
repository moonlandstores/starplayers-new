import React, { useEffect, useRef } from "react";

export function multiplier(ms) {
  const slope = 5390 / Math.log2(100 / 64);
  return Math.min(
    1000,
    Math.floor(
      100 *
        (ms <= 50220
          ? 2 ** (Math.max(0, ms) / 8370)
          : 64 * 2 ** ((ms - 50220) / slope)) +
        1e-8,
    ) / 100,
  );
}
export function elapsed(s) {
  return s.now - s.start + performance.now() - s.anchor;
}
const asset = name => "/images/patang/" + name + ".png";
const MAIN_KITE = "patang"; // Use "patang-bans" for the bamboo artwork.
function loadSprite(name) {
  const image = new Image();
  image.src = asset(name);
  return image;
}
function ready(image) { return image.complete && image.naturalWidth > 0; }
function kite(g, sprites, x, y, size, angle, t) {
  g.save();
  g.translate(x, y);
  g.rotate(angle);
  const height = 1.4 * size;
  if (ready(sprites.tail)) {
    g.save();
    g.translate(0, height * .47);
    g.rotate(Math.sin(t) * .19);
    g.drawImage(sprites.tail, -size * .14, 0, size * .28, size * .74);
    g.restore();
  }
  if (ready(sprites.body)) {
    const width = height * sprites.body.naturalWidth / sprites.body.naturalHeight;
    g.drawImage(sprites.body, -width / 2, -height / 2, width, height);
  }
  g.restore();
}
function Layer({name, className}) {
  return <img src={asset(name)} alt="" draggable={false} className={className}
    style={{background:"transparent", opacity:1, clipPath:"none", pointerEvents:"none", objectFit:"fill"}} />;
}
// Coordinates are fractions of the stage. One full wave takes eight seconds.
function flightPosition(ms) {
  const firstPeak = 8370;
  const time = Math.max(0, ms);
  if (time < firstPeak) {
    const progress = (1 - Math.cos(Math.PI * time / firstPeak)) / 2;
    return { x: .25 + .53 * progress, y: .72 - .51 * progress, rising: true };
  }
  const phase = (time - firstPeak) * Math.PI / 4000;
  return { x: .78, y: .21 + .15 * (1 - Math.cos(phase)), rising: Math.sin(phase) < 0 };
}

function crossingTime(x) {
  return Math.ceil(x <= 64 ? 8370 * Math.log2(x) : 50220 + 5390 * Math.log2(x / 64) / Math.log2(100 / 64));
}
export default function Stage({ snapshot: s, displayX, online }) {
  const ref = useRef(),
    current = useRef(),
    title = useRef(),
    count = useRef(),
    meter = useRef(),
    night = useRef();
  current.current = s;
  useEffect(() => {
    const c = ref.current,
      g = c.getContext("2d");
    let w,
      h,
      frame,
      last = -1;
    const sprites = {
      body: loadSprite(MAIN_KITE), tail: loadSprite("poonch"), line: loadSprite("dor"),
      spark: loadSprite("chamak"), pull: loadSprite("flyer-pull"), cut: loadSprite("flyer-cut")
    };
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    function resize() {
      const box = c.getBoundingClientRect();
      w = box.width;
      h = box.height;
      const dpr = Math.min(devicePixelRatio || 1, 2);
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    const ro = new ResizeObserver(resize);
    ro.observe(c);
    resize();
    function draw(t) {
      frame = requestAnimationFrame(draw);
      if (t - last < (reduced ? 80 : 15)) return;
      last = t;
      const v = current.current,
        ms = elapsed(v),
        p = v.phase,
        x = v.crash ?? multiplier(ms),
        sec = t / 1000;
      const serverTime = v.start + ms;
      // IST is UTC+05:30. Use the round clock across devices.
      const minute = Math.floor((serverTime + 330 * 60000) / 60000) % 60;
      const liveLabel = "Live " + (minute + v.players);
      if (count.current.textContent !== liveLabel) count.current.textContent = liveLabel;
      const cut = p === "cut";
      const flightMs = cut ? crossingTime(x) : Math.max(0, ms);
      const flight = flightPosition(flightMs);
      const sinceCut = cut ? Math.max(0, ms - flightMs) : 0;
      const fall = Math.min(1.5, sinceCut / 1250);
      const px = flight.x + .075 * fall;
      let py = flight.y + .95 * fall * fall;
      if (p === "waiting" && !reduced && ms > -1000 && ms < 0)
        py -= .018 * Math.sin(Math.PI * (1 + ms / 1000)) ** 2;

      g.clearRect(0, 0, w, h);
      const size = Math.min(w * .145, h * .18), sx = px * w, sy = py * h;
      const actor = cut ? sprites.cut : sprites.pull;
      const height = Math.min(82, h * .18, w * .15);
      const feetX = .162 * w, feetY = .865 * h;
      // Keep the feet planted while the flyer pulls, follows and releases the line.
      const beat = flightMs * 2 * Math.PI / 1250;
      const lean = reduced ? 0 : p === "flying"
        ? (.14 * Math.sin(beat) + .045 * Math.sin(2 * beat)) * Math.min(1, flightMs / 250)
        : cut ? -.13 * Math.sin(Math.PI * Math.min(1, sinceCut / 800))
        : .035 * Math.sin(sec * 3);
      const pullWidth = height * (ready(sprites.pull) ? sprites.pull.naturalWidth / sprites.pull.naturalHeight : .72);
      const gripX = pullWidth * .42, gripY = -height * .65;
      const anchorX = feetX + gripX * Math.cos(lean) - gripY * Math.sin(lean);
      const anchorY = feetY + gripX * Math.sin(lean) + gripY * Math.cos(lean);
      if (ready(sprites.line) && (!cut || sinceCut < 420)) {
        const endX = flight.x * w, endY = cut ? flight.y * h : sy;
        g.globalAlpha = cut ? 1 - sinceCut / 420 : 1;
        g.drawImage(sprites.line, anchorX, endY, endX - anchorX, anchorY - endY);
        g.globalAlpha = 1;
      }
      if (ready(actor)) {
        const width = height * actor.naturalWidth / actor.naturalHeight;
        g.save();
        g.translate(feetX, feetY);
        g.rotate(lean);
        g.drawImage(actor, -width * .54, -height, width, height);
        g.restore();
      }
      kite(
        g, sprites,
        sx,
        sy,
        size,
        0.12 +
          0.09 * Math.sin(sec * 2) +
          (cut ? sinceCut / 260 : 0),
        sec * 4,
      );
      if (p === "flying" && !reduced) {
        const m = [2, 5, 10, 20].findLast((v) => x >= v);
        if (m && x / m < 1.09 && ready(sprites.spark)) {
          const sparkSize = Math.max(7, size * .12);
          for (let i = 0; i < 9; i++) {
            const a = i * 2.4 + sec * 0.6,
              r = size * (0.64 + (x / m - 1) * 3);
            g.drawImage(sprites.spark, sx + Math.cos(a) * r - sparkSize/2, sy + Math.sin(a) * r - sparkSize/2, sparkSize, sparkSize);
          }
        }
      }
      const label =
        p === "waiting"
          ? Math.max(1, Math.ceil(-ms / 1000)) + "s"
          : x.toFixed(2) + "x";
      if (p === "waiting" && title.current && title.current.textContent !== label)
        title.current.textContent = label;
      night.current.style.opacity = Math.min(0.7, Math.log2(x) * 0.12);
      meter.current.style.transform =
        "scaleX(" + Math.max(0, Math.min(1, 1 + ms / 6000)) + ")";
    }
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
    };
  }, []);
  return (
    <section className={"pu-stage " + s.phase} aria-label="Live udaan" style={{backgroundImage: `url(${asset("aasman-shaam")})`, backgroundSize:"100% 100%"}}>
      <div className="pu-night" ref={night} />
      <Layer className="pu-sun" name="suraj" />
      <Layer className="pu-cloud c1" name="baadal" />
      <Layer className="pu-cloud c2" name="baadal" />
      <Layer className="pu-far f1" name="door-ki-patang-neeli" />
      <Layer className="pu-far f2" name="door-ki-patang-hari" />
      <Layer className="pu-far f3" name="door-ki-patang-sunahri" />
      <Layer className="pu-roofs" name="chhatein-peeche" />
      <Layer className="pu-roofs" name="chhatein-aage" />
      <canvas ref={ref} aria-hidden="true" />
      <div className="pu-center">
        {s.phase === "cut" && <b>KAI PO CHE!</b>}
        {s.phase === "waiting" && <b>Agli udaan</b>}
        {s.phase === "waiting" ? <strong key="clock" ref={title} /> : <strong key="multiplier">{displayX.toFixed(2)}x</strong>}
        <small>
          {!online
            ? "Connection wapas aa raha hai…"
            : s.phase === "waiting"
              ? "Bet lagao — patang chhat se uthne wali hai"
              : s.phase === "cut"
                ? "Dor kat gayi — agli udaan jaldi"
                : "Patang ud rahi hai… dor kabhi bhi kat sakti hai"}
        </small>
        <div className="pu-meter" hidden={s.phase !== "waiting"}>
          <i ref={meter} />
        </div>
      </div>
      <footer>
        <b>UDAAN #{s.id}</b>
        <b ref={count} title="Live index · IST ka minute + is udaan ke khiladi" />
      </footer>
    </section>
  );
}
