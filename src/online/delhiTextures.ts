import * as THREE from 'three';

/** Deterministic pigments and street wear. These textures are baked once per scene. */
export function seededDelhi(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function paint(width: number, height: number, bake: (c: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const c = canvas.getContext('2d')!;
  bake(c);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

function weather(c: CanvasRenderingContext2D, rng: () => number, strength: number) {
  const { width, height } = c.canvas;
  const data = c.getImageData(0, 0, width, height);
  const buffer = data.data;
  for (let i = 0; i < buffer.length; i += 4) {
    const delta = (rng() - 0.5) * strength;
    buffer[i] += delta;
    buffer[i + 1] += delta;
    buffer[i + 2] += delta;
  }
  c.putImageData(data, 0, 0);
}

const SHOP_SIGNS = [
  ['चाय घर', 'CHAI HOUSE', '#884437'], ['दिल्ली', 'DELHI TRADERS', '#155256'],
  ['कपड़ा बाज़ार', 'KAPOOR TEXTILES', '#2c4158'], ['मिठाई', 'MITHAI BHANDAR', '#994437'],
  ['दवा की दुकान', 'PHARMACY', '#286352'], ['किताबें', 'INDIA BOOK DEPOT', '#3f4951'],
  ['दर्जी', 'MODERN TAILORS', '#73413b'], ['मसाले', 'SPICE MARKET', '#8b6327'],
  ['साइकिल', 'CYCLE WORKS', '#29535c'], ['हार्डवेयर', 'HARDWARE', '#774630'],
  ['रेडियो', 'RADIO SERVICE', '#35505b'], ['पुरानी दिल्ली', 'OLD DELHI DHABA', '#713835'],
];

const PLASTER = ['#ead2ac', '#c28569', '#d9ceb6', '#dbb094', '#afbbb2', '#b56950', '#d9bf95', '#e9dab9'];
export const FACADE_COLS = 6;

// A 4 × 2 masonry atlas. Each panel is divided into six bays, including two shop fronts.
function facades(rng: () => number) {
  return paint(2048, 2048, c => {
    const box = (x: number, y: number, w: number, h: number, fill: string) => {
      c.fillStyle = fill;
      c.fillRect(x, y, w, h);
    };
    const shade = (x: number, y: number, w: number, h: number, fill: string) => {
      const gradient = c.createLinearGradient(x, y, x, y + h);
      gradient.addColorStop(0, fill);
      gradient.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = gradient;
      c.fillRect(x, y, w, h);
    };
    const arch = (x: number, y: number, w: number, h: number, color: string) => {
      c.beginPath();
      c.arc(x + w / 2, y + w / 2, w / 2, Math.PI, 2 * Math.PI);
      c.lineTo(x + w, y + h);
      c.lineTo(x, y + h);
      c.closePath();
      c.fillStyle = color;
      c.fill();
    };
    PLASTER.forEach((wall, index) => {
      c.save();
      c.translate(index % 4 * 512, Math.floor(index / 4) * 1024);
      c.beginPath();
      c.rect(0, 0, 512, 1024);
      c.clip();
      box(0, 0, 512, 1024, wall);
      const wood = ['#4b3630', '#303b3c', '#2f4541', '#55362b'][index % 4];
      // Lime wash, dressed sandstone joints and soot running under the parapets.
      for (let y = 0; y < 1024; y += 28) {
        box(0, y, 512, 1, '#63462a36');
        box(0, y + 1, 512, 1, '#ffffec3b');
        for (let x = (y % 56 ? 32 : 0); x < 512; x += 64) {
          box(x, y, 1, 28, '#643d2a32');
          box(x, y, 64, 28, rng() < 0.5 ? '#ffedd90a' : '#23190908');
        }
      }
      for (let i = 0; i < 1800; i++) {
        box(rng() * 512, rng() * 1024, 2 + rng() * 5, rng() * 40, '#4828110a');
      }
      for (let f = 0; f < 4; f++) {
        const base = f * 194;
        box(0, base + 2, 512, 8, '#fff3dd6f');
        box(0, base + 11, 512, 4, '#4c302682');
        shade(0, base + 15, 512, 45, '#351d116e');
        for (let i = 0; i < 60; i++) shade(rng() * 512, base + 15, 1 + rng() * 4, 30 + 120 * rng(), '#3720142e');
        for (let col = 0; col < FACADE_COLS; col++) {
          const x = 5 + col * 84, y = base + 32;
          const round = index % 3 === 0 || (f === 0 && index % 2 === 0);
          const frame = round ? arch : box;
          frame(x + 8, y + 4, 65, 140, '#492f2477');
          frame(x + 5, y, 65, 140, '#fff3d88f');
          frame(x + 9, y + 6, 57, 130, wood);
          frame(x + 12, y + 11, 51, 122, '#101b23');
          const curtain = rng() > 0.65;
          const sky = rng() > 0.5 ? '#627781' : '#4a575b';
          const sy = round ? 40 : 15;
          for (let a = 0; a < 2; a++) {
            for (let b = 0; b < 3; b++) {
              const py = y + sy + b * ((128 - sy) / 3);
              const px = x + 14 + a * 25;
              box(px, py, 22, (128 - sy) / 3 - 3, b === 0 ? sky : b === 1 ? '#313c40' : '#222a2b');
              if (curtain) box(px + a * 8, py, 13, (128 - sy) / 3 - 3, '#d0985d86');
            }
          }
          if (rng() < 0.35) {
            box(x + 11, y + sy - 3, 53, 133 - sy, wood);
            for (let b = sy; b < 128; b += 5) box(x + 13, y + b, 49, 2, '#afa48775');
          }
          box(x + 1, y + 140, 73, 6, '#eee0c7');
          shade(x + 2, y + 146, 72, 20, '#29190eaa');
          if (rng() < 0.16) {
            box(x + 47, y + 108, 28, 28, '#ded6be');
            box(x + 49, y + 110, 20, 23, '#65685c');
            for (let b = 0; b < 8; b++) box(x + 49, y + 111 + b * 3, 20, 1, '#c8bfae');
            shade(x + 47, y + 136, 28, 20, '#151911dc');
          }
        }
        if (f % 2) {
          box(0, base + 135, 512, 4, '#231a17');
          box(0, base + 144, 512, 2, '#231a17');
          for (let i = 0; i < 512; i += 8) box(i, base + 138, 2, 53, '#312e2c');
          box(0, base + 179, 512, 2, '#231a17');
        }
      }
      for (let k = 0; k < 2; k++) {
        const x = k * 252 + 5;
        const [hindi, text, color] = SHOP_SIGNS[(2 * index + k) % SHOP_SIGNS.length];
        box(x, 788, 248, 230, '#5e4232');
        box(x + 4, 791, 240, 65, color);
        box(x + 9, 796, 230, 1, '#e7c482');
        box(x + 9, 849, 230, 1, '#e7c482');
        c.textAlign = 'center';
        c.fillStyle = '#fff5d4';
        c.font = 'bold 25px sans-serif';
        c.fillText(hindi, x + 124, 822, 217);
        c.font = 'bold 17px Georgia, serif';
        c.fillText(text, x + 124, 843, 217);
        for (let j = 0; j < 3; j++) {
          const sx = x + 5 + j * 80;
          box(sx, 860, 78, 156, '#22292a');
          if (rng() > 0.5) {
            for (let m = 0; m < 36; m++) {
              box(sx, 861 + 4 * m, 77, 3, '#656557');
              box(sx, 861 + 4 * m, 52 + 26 * rng(), 1, '#a9ac99');
            }
          } else {
            box(sx + 3, 863, 70, 125, '#405158');
            box(sx + 6, 905, 64, 81, '#212827');
            for (let t = 0; t < 2; t++) {
              const sy = 982 - t * 26;
              for (let n = 0; n < 7; n++) {
                const h = 8 + 13 * rng();
                box(sx + 7 + 9 * n, sy - h, 5, h, rng() < 0.65 ? '#827461' : '#af7a4c');
              }
              box(sx + 6, sy, 65, 4, '#332921');
            }
            box(sx + 37, 863, 5, 124, '#473529');
            box(sx + 4, 900, 68, 6, '#473529');
            box(sx, 991, 76, 16, color);
          }
        }
        shade(x, 860, 245, 57, '#091017cc');
      }
      shade(0, 1017, 512, -50, '#15110eaa');
      for (const x of [0, 507]) box(x, 0, 5, 1024, '#63443183');
      c.restore();
    });
    weather(c, rng, 20);
  });
}

function street(rng: () => number) {
  return paint(1024, 1024, c => {
    c.fillStyle = '#66625b';
    c.fillRect(0, 0, 1024, 1024);
    for (let i = 0; i < 620; i++) {
      const x = rng() * 1024, y = rng() * 1024;
      const r = 24 + 148 * rng();
      const gradient = c.createRadialGradient(x, y, 0, x, y, r);
      gradient.addColorStop(0, rng() < 0.55 ? '#211f1c21' : '#ead4a71c');
      gradient.addColorStop(1, '#3b352800');
      c.fillStyle = gradient;
      c.fillRect(x-r, y-r, 2*r, 2*r);
    }
    for (let i = 0; i < 70; i++) {
      c.strokeStyle = '#1d1b1873';
      c.lineWidth = 0.25 + rng() * 1.2;
      let x = rng() * 1024, y = rng() * 1024;
      const drift = (rng()-0.5) * 13;
      c.beginPath();
      c.moveTo(x, y);
      for (let j = 0; j < 17; j++) {
        x += (rng()-0.5) * 13 + drift;
        y += (rng()-0.2) * 12;
        c.lineTo(x, y);
      }
      c.stroke();
    }
    // Worn-in pair of tyre paths; the faint strips fade before tile boundaries.
    for (let i=0; i<13; i++) {
      const x=80+840*rng(), y=82+632*rng(), dx=(rng()-.5)*170;
      const strip=c.createLinearGradient(x,y,x+dx,y+270);
      strip.addColorStop(0,'#2d272300');
      strip.addColorStop(.4,'#1f1b173b');
      strip.addColorStop(1,'#2d272300');
      c.strokeStyle=strip;
      c.lineWidth=1.9;
      for (const track of [-39,39]) for(let j=0;j<5;j++) {
        const sx=x+track+j*2.2;
        c.beginPath();
        c.moveTo(sx,y);
        c.quadraticCurveTo(sx+dx*.8,y+125,sx+dx,y+270);
        c.stroke();
      }
    }
    for(let i=0;i<3800;i++) {
      c.fillStyle=i%2?'#2f29276e':'#d3c2a758';
      c.fillRect(1024*rng(),1024*rng(),.5+rng()*2,.8+rng()*1.6);
    }
    weather(c, rng, 48);
  });
}

function sandstone(rng: () => number) {
  return paint(512, 512, c => {
    c.fillStyle = '#e1b783';
    c.fillRect(0,0,512,512);
    for (let y = 0; y < 512; y += 32) {
      for (let x = (y % 64 ? -32 : 0); x < 512; x += 64) {
        c.fillStyle = rng() < 0.5 ? '#f3ddab52' : '#98502e33';
        c.fillRect(x, y, 64, 32);
        c.fillStyle = '#52311e60';
        c.fillRect(x, y, 64, 1.2);
        c.fillRect(x, y, 1, 32);
        c.fillStyle = '#fff1cb7a';
        c.fillRect(x, y+1, 64, 1);
      }
    }
    weather(c, rng, 29);
  });
}

function green(rng: () => number) {
  return paint(512, 512, c => {
    const tips: number[][] = [];
    const branch = (x: number, y: number, angle: number, length: number, radius: number, depth: number) => {
      const ex = x + length * Math.sin(angle), ey = y - length * Math.cos(angle);
      c.lineWidth = radius;
      c.lineCap = 'round';
      c.strokeStyle = '#4d4032';
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(ex, ey);
      c.stroke();
      if (depth === 0) { tips.push([ex,ey]); return; }
      for (let k = -1; k <= 1; k++) {
        branch(ex, ey, angle + k * 0.54 + rng() * 0.5 - 0.25,
          length * (0.62 + rng() * 0.15), radius * 0.58, depth - 1);
      }
    };
    branch(256, 512, 0, 151, 17, 5);
    tips.sort((a,b) => b[1] - a[1]);
    for (const [x,y] of tips) {
      const tone = rng() * 20 - y / 17;
      for (let i = 0; i < 180; i++) {
        const angle = rng() * 2 * Math.PI;
        const d = Math.sqrt(rng()) * 28;
        const dx = x + Math.cos(angle)*d, dy = y + Math.sin(angle)*d;
        const light = 31 + tone - (dy - y) * 0.55 + rng() * 14;
        c.fillStyle = 'hsl(' + (68 + 18 * rng()) + ', 37%,' + Math.max(11, light) + '%)';
        c.fillRect(dx, dy, 2 + 4*rng(), 1+4*rng());
      }
    }
  });
}

function plaque() {
  return paint(512, 128, c => {
    c.fillStyle = '#e9b779';
    c.fillRect(0,0,512,128);
    c.font = 'bold 83px Georgia, serif';
    c.textAlign = 'center';
    c.fillStyle = '#f9d8a5';
    c.fillText('I N D I A', 256, 95);
    c.fillStyle = '#86502e';
    c.fillText('I N D I A', 255, 92);
    for (const x of [55,457]) {
      c.beginPath();
      c.arc(x, 63, 24, 0, Math.PI*2);
      c.strokeStyle = '#935b37';
      c.lineWidth = 3;
      c.stroke();
      c.font = 'bold 41px Georgia, serif';
      c.fillText('✦', x, 78);
    }
  });
}

function streetSigns() {
  return paint(512,1024,c => {
    c.fillStyle='#125346';
    c.fillRect(0,0,512,1024);
    [['इंडिया गेट','India Gate'],['कनॉट प्लेस','Connaught Place'],['लाल किला','Red Fort'],['यमुना मार्ग','Yamuna Marg']]
      .forEach(([hindi,english],i)=>{
        const y=i*256;
        c.strokeStyle='#eff3e8';
        c.lineWidth=6;
        c.strokeRect(12,y+12,488,232);
        c.fillStyle='#eff3e8';
        c.font='bold 51px sans-serif';
        c.textAlign='center';
        c.fillText(hindi,215,y+103,366);
        c.font='bold 43px sans-serif';
        c.fillText(english,215,y+168,366);
        c.font='bold 90px sans-serif';
        c.fillText(i%2?'→':'↑',441,y+157);
      });
    weather(c,seededDelhi(3),14);
  });
}

export function delhiTextures() {
  const rng = seededDelhi(71821);
  return { walls: facades(rng), road: street(rng), stone: sandstone(rng), tree: green(rng), plaque: plaque(), signs:streetSigns() };
}
