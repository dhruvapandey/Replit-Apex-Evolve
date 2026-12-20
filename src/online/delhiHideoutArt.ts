import { DELHI_HIDEOUTS, HIDEOUT_ROOF, hideoutBounds, hideoutPoint, hideoutSkylights, type DelhiHideout } from '../game/delhiHideouts';
import type { Batch, Point } from './delhiGeometry';

// Keep roadside trees, awnings and poles out of walkable shop courts.
export function overlapsHideout(x: number, z: number, rx = .65, rz = rx) {
  return DELHI_HIDEOUTS.some(h => {
    const { minX, maxX, minZ, maxZ } = hideoutBounds(h);
    return x > minX - rx && x < maxX + rx && z > minZ - rz && z < maxZ + rz;
  });
}

// Work in the wall's local coordinates, left to right when facing it.
function facade(h: DelhiHideout, side: number, forward: number, rightWall = false) {
  return (u: number, y: number, relief = 0): Point => {
    const p = rightWall
      ? hideoutPoint(h, side + relief, forward + u)
      : hideoutPoint(h, side - u, forward + relief);
    return [p.x, y, p.z];
  };
}

type Face = ReturnType<typeof facade>;
const enamel = 0x13645f, teal = 0x54e6d0, cream = 0xffedbc, umber = 0x43342d;

// Each open entrance is framed in teal, up to the roof fascia.
function doorway(b: Batch, at: Face) {
  b.quad(at(-1.49,3.08,.05),at(1.49,3.08,.05),at(1.49,3.32,.05),at(-1.49,3.32,.05),enamel);
  b.quad(at(-1.27,3.08,.052),at(1.27,3.08,.052),at(1.27,3.15,.052),at(-1.27,3.15,.052),teal);
  for (const sign of [-1, 1]) {
    const pt = (u: number, y: number, q = .015) => at(sign * 1.345 + u, y, q);
    b.quad(pt(-.144,.18), pt(.144,.18), pt(.144,3.08), pt(-.144,3.08), enamel);
    for (const y of [.28, 2.72, 2.9]) {
      b.quad(pt(-.144,y,.019),pt(.144,y,.019),pt(.144,y+.09,.019),pt(-.144,y+.09,.019),teal);
    }
    const edge = -sign * .109;
    b.quad(pt(edge-.033,.18,.021),pt(edge+.033,.18,.021),pt(edge+.033,3.08,.021),pt(edge-.033,3.08,.021),teal);
    for (const y of [1.32, 1.76]) {
      const slope = sign*.077;
      b.quad(pt(-.075,y+slope,.022),pt(.075,y-slope,.022),
        pt(.075,y+.095-slope,.022),pt(-.075,y+.095+slope,.022),cream);
      b.quad(pt(-.075,y+.154-slope,.022),pt(.075,y+.154+slope,.022),
        pt(.075,y+.249+slope,.022),pt(-.075,y+.249-slope,.022),cream);
    }
  }
  // A painted threshold, also visible from an oblique approach.
  b.quad(at(-1.2,.19,.43),at(1.2,.19,.43),at(1.2,.19,-.32),at(-1.2,.19,-.32),enamel);
  for (const q of [.03,.26]) for (const s of [-1,1]) {
    const a = Math.min(0,s*.63), c = Math.max(0,s*.63);
    const tip = (x: number, offset: number) => at(x,.194,q + Math.abs(x)*.26 + offset);
    b.quad(tip(a,0),tip(c,0),tip(c,-.085),tip(a,-.085),teal);
  }
}

// A sheet-metal canopy with dark fascia and inset strip lights. Keep these
// faces in the site's existing batch so the whole roof vanishes on breach.
function canopy(trim: Batch, h: DelhiHideout) {
  const { bottom, top } = HIDEOUT_ROOF;
  const steel = [0x577474, 0x666c68, 0x54726a][h.id % 3];
  for (const p of h.roofPanels) {
    const x = (p.minX+p.maxX)/2, z = (p.minZ+p.maxZ)/2;
    const w = p.maxX-p.minX, d = p.maxZ-p.minZ;
    trim.box(x,(top+bottom)/2,z,w,top-bottom,d,0x293537);
    trim.floor(x,top+.003,z,w,d,steel);
    // Negative widths give downward-facing ceiling panels.
    trim.floor(x,bottom-.003,z,-w,d,0xe1d8c3);
  }
  // Recessed weather trim around each shaft, always outside the opening.
  for (const p of hideoutSkylights(h)) {
    const x = (p.minX+p.maxX)/2, z = (p.minZ+p.maxZ)/2;
    const w = p.maxX-p.minX, d = p.maxZ-p.minZ;
    for (const s of [-1,1]) {
      trim.floor(x+s*(w/2+.06),bottom-.01,z,-.12,d+.24,0x564c3d);
      trim.floor(x,bottom-.01,z+s*(d/2+.06),-w,.12,0x564c3d);
      trim.floor(x+s*(w/2+.04),top+.01,z,.08,d+.16,0xe5bf70);
      trim.floor(x,top+.01,z+s*(d/2+.04),w,.08,0xe5bf70);
    }
  }
  const sideways = h.facing === 'east' || h.facing === 'west';
  const strip = (side:number, y:number, width:number, length:number, color:number, down=false) => {
    const { x, z } = hideoutPoint(h, side, 0);
    trim.floor(x, y, z, (down ? -1 : 1)*(sideways ? length : width), sideways ? width : length, color);
  };
  for (let s=-3.5;s<=3.5;s+=.5) if (Math.abs(s)>=1.5) strip(s,top+.01,.036,h.depth,0x384d4c);
  for (const s of [-2, 2]) strip(s,bottom-.01,.09,h.depth-.5,0x55493e,true);
  for (const s of [-2.8,2.8]) {
    strip(s,bottom-.012,.32,2.2,0x665f52,true);
    strip(s,bottom-.018,.22,2,0xfff7d1,true);
  }
}

// On the approach parallel to a gully the actual entrance is out of view.
// Repeat its colour and direction up the street, including at the spawn.
function sideGuide(b: Batch, at: Face) {
  const panel = (l: number, bottom: number, r: number, top: number, q: number, color: number) =>
    b.quad(at(l,bottom,q),at(r,bottom,q),at(r,top,q),at(l,top,q),color);
  panel(.49,1.15,2.51,1.98,.012,umber);
  panel(.53,1.19,2.47,1.94,.017,enamel);
  for (const x of [.79,1.32,1.85]) {
    const pt = (dx:number, y:number) => at(x+dx,1.565+y,.023);
    b.quad(pt(0,0),pt(.19,0),pt(.45,.25),pt(.26,.25),cream);
    b.quad(pt(.26,-.25),pt(.45,-.25),pt(.19,0),pt(0,0),cream);
  }
  // Short L-shaped pavement stripe leads around the corner to the threshold.
  const road = (u:number, q:number) => at(u,.03,q);
  b.quad(road(-.3,.62),road(2.96,.62),road(2.96,.48),road(-.3,.48),teal);
  b.quad(road(-.3,.48),road(-.16,.48),road(-.16,.03),road(-.3,.03),teal);
}

// Re-use the two Hindi/English storefronts at the base of each atlas cell.
function shop(signs: Batch, trim: Batch, at: Face, width: number, index: number) {
  const left = -width/2, right = width/2;
  const u = ((index >> 1) % 4 * 512 + index % 2 * 252 + 5) / 2048;
  const v = index % 16 < 8 ? .5 : 0;
  signs.quad(at(left,.21,.012),at(right,.21,.012),at(right,2.96,.012),at(left,2.96,.012),
    0xffffff,[u,v+6/2048,u+248/2048,v+236/2048]);
  for (let k = 0; k < 10; k++) {
    const a = left + width*k/10, c = left + width*(k+1)/10;
    const color = k % 2 ? [enamel,0xac4532,0xb27930][index%3] : 0xebd0a2;
    trim.quad(at(a,2.05,.22),at(c,2.05,.22),at(c,2.18,.012),at(a,2.18,.012),color);
    trim.quad(at(a,1.94,.22),at(c,1.94,.22),at(c,2.05,.22),at(a,2.05,.22),color);
  }
}

export function hideoutArt(stone: Batch, signs: Batch, trim: Batch, sites = DELHI_HIDEOUTS) {
  for (const h of sites) {
    const bounds = hideoutBounds(h);
    const w = bounds.maxX-bounds.minX, d = bounds.maxZ-bounds.minZ;
    // The dark stone plinth clears kerbs where a court spans the pavement.
    trim.box(h.x,.09,h.z,w,.18,d,0x5d564e);
    // Bake a patch of warm daylight into the same stone tiles under each
    // opening so exposed positions read clearly even with shadows disabled.
    const l = bounds.minX+.29, r = bounds.maxX-.29, f = bounds.maxZ-.29, n = bounds.minZ+.29;
    stone.floor(h.x,.184,h.z,r-l,f-n,0x857f74,[0,0,(r-l)/6,(f-n)/6]);
    for (const p of hideoutSkylights(h)) {
      stone.floor((p.minX+p.maxX)/2,.187,(p.minZ+p.maxZ)/2,p.maxX-p.minX,p.maxZ-p.minZ,0xffedc7,
        [(p.minX-l)/6,(f-p.maxZ)/6,(p.maxX-l)/6,(f-p.minZ)/6]);
    }
    const tint = [0xf1d2b7,0xe8f1f4,0xe6b1a3,0xfde5c8][h.id%4];
    for (const wall of h.walls) {
      const x=(wall.minX+wall.maxX)/2, z=(wall.minZ+wall.maxZ)/2;
      const width=wall.maxX-wall.minX, depth=wall.maxZ-wall.minZ;
      const top=wall.height;
      stone.box(x,top/2,z,width,top,depth,tint,3.6);
      trim.box(x,.31,z,width+.018,.36,depth+.018,0x685447);
      trim.box(x,top-.14,z,width+.045,.08,depth+.045,umber);
      trim.box(x,top-.05,z,width+.09,.1,depth+.09,0xe1c096);
    }
    canopy(trim,h);
    doorway(trim,facade(h,1.4,h.depth/2));
    if (h.exit) {
      doorway(trim,facade(h,h.width/2,-1.5,true));
      sideGuide(trim,facade(h,h.width/2,0,true));
    }
    shop(signs,trim,facade(h,-1.9,h.depth/2),3.15,h.id);
    shop(signs,trim,facade(h,0,-h.depth/2+.3),6.55,h.id+5);
  }
}
