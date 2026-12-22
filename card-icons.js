export function drawCardIcon(target,icon,ink) {
  // Cut details out of the icon layer, not the paper beneath it.
  const layer = document.createElement("canvas");
  layer.width = layer.height = 300;
  const ctx = layer.getContext("2d");
  ctx.scale(3,3);
  const cut = "cut";
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  function paint(path,color,width=4) {
    if (color) {
      ctx.globalCompositeOperation = color===cut ? "destination-out" : "source-over";
      ctx.fillStyle = ink;
      ctx.fill(path);
      ctx.globalCompositeOperation = "source-over";
    }
    if (width) {
      ctx.lineWidth = width;
      ctx.strokeStyle = ink;
      ctx.stroke(path);
    }
  }
  const shape = (d,...style) => paint(new Path2D(d),...style);
  function circle(x,y,r,...style) {
    const path = new Path2D();
    path.arc(x,y,r,0,Math.PI*2);
    paint(path,...style);
  }
  function round(x,y,angle,scale) {
    ctx.save();
    ctx.translate(x,y);
    ctx.rotate(angle);
    ctx.scale(scale,scale);
    shape("M-10 0V-17Q-9-32 0-35Q9-32 10-17V0Z",ink);
    shape("M-13-9H13V28H-13Z",cut);
    shape("M-8-6H-3V25H-8Z",ink,0);
    shape("M-15 27H15V35H-15Z",ink);
    ctx.restore();
  }
  switch (icon) {
    case "skip":
      shape("M50 5Q64 17 86 18V44Q86 77 50 94Q14 77 14 44V18Q36 17 50 5Z",cut);
      shape("M50 16Q61 25 76 26V44Q76 69 50 82Q24 69 24 44V26Q39 25 50 16Z",ink,3);
      shape("M33 34L52 47L33 60ZM55 34H64V60H55Z",cut,0);
      break;
    case "peek":
      shape("M25 27L18 18M50 19V7M75 27L82 18M33 81L28 88M67 81L72 88",null,5);
      shape("M4 51Q50 -4 96 51Q50 106 4 51Z",cut,5);
      circle(50,51,23,ink);
      shape("M46 32L49 41L58 44L49 47L46 56L43 47L34 44L43 41Z",cut,0);
      circle(58,58,3,cut,0);
      break;
    case "aim":
      circle(50,50,38,ink,5);
      circle(50,50,28,cut,0);
      circle(50,50,17,ink,0);
      circle(50,50,7,cut,0);
      shape("M50 4V25M50 75V96M4 50H25M75 50H96",null,7);
      break;
    case "draw":
      round(27,49,.26,1.04);
      shape("M41 59H65M53 47V71",null,6);
      shape("M71 38L84 28V79M73 79H95",null,8);
      break;
    case "rapid":
      shape("M22 16H43M5 44H24M13 56H30M20 84H44",null,4);
      round(64,23,Math.PI/2,.63);
      round(58,50,Math.PI/2,.81);
      round(64,77,Math.PI/2,.63);
      break;
    case "reverse":
      shape("M10 52Q11 20 45 20H59V7L91 30L59 53V40H42Q20 40 10 52Z",ink);
      shape("M90 48Q89 80 55 80H41V93L9 70L41 47V60H58Q80 60 90 48Z",ink);
      break;
    case "reroll":
      circle(50,51,25,ink,0);
      for (let i=0;i<6;i++) {
        const a = i*Math.PI/3;
        circle(50+15*Math.sin(a),51-15*Math.cos(a),5.5,cut,0);
      }
      circle(50,51,4,cut,0);
      shape("M82 24A42 42 0 1 0 92 61L81 59A31 31 0 1 1 73 31L79 38L94 42L92 14Z",ink,3);
      break;
    case "steal":
      shape("M17 22L49 10L65 57L33 69Z",ink);
      shape("M48 11L83 20L71 68L36 59Z",cut);
      shape("M64 19L66 26L73 30L65 31L61 38L60 30L53 26L61 25Z",ink,0);
      shape("M5 39Q27 34 50 44Q73 34 95 39L88 67Q83 92 58 80L50 73L42 80Q17 92 12 67Z",ink);
      shape("M19 52Q37 53 43 65Q24 73 19 52ZM81 52Q63 53 57 65Q76 73 81 52Z",cut,0);
      break;
    case "shuffle":
      shape("M13 30H30Q42 30 50 50T70 70H87M77 60L87 70L77 80",null,6);
      shape("M13 70H30Q42 70 50 50T70 30H87M77 20L87 30L77 40",null,6);
      break;
    default:
      throw new Error(`Unknown card icon: ${icon}`);
  }
  target.drawImage(layer,0,0,100,100);
}
