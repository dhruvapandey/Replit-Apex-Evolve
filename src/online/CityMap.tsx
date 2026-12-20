import { useId, type MouseEvent } from 'react';
import { DELHI_ARENA, DELHI_LIMIT, delhiWalls } from '../game/delhi';
import { DELHI_HIDEOUTS, hasHideouts, intactHideouts } from '../game/delhiHideouts';
import { sightFan } from './stealth';
import { DRONE_COUNT, droneCount, droneFan, litSkylights } from './surveillance';
import type { XzPoint } from '../game/physics';
import { delhiRoute } from './delhiNavigation';
import { DELHI_SWEEP_SECONDS, SQUAD_IDS, type OnlineSnapshot, type PlayerId, type SurveillanceDrone } from './protocol';
import { INFANTRY_SPAWNS, SQUAD_SPAWNS } from './simulation';
import { HUNTER_ORDER, specialist } from './squadRoles';
import type { MapFocus } from './briefing';
import './map.css';

type Props = {
  snapshot?: OnlineSnapshot;
  playerId?: PlayerId;
  expanded?: boolean;
  briefingFocus?: MapFocus;
  previewInfantry?: boolean;
  previewSquad?: boolean;
  previewDuel?: boolean;
  touch?: boolean;
  waypoint?: XzPoint;
  onPin?: (point: XzPoint) => void;
};

const districts = [
  { x: -93, z: -27, name: 'BAZAAR' },
  { x: 99, z: 30, name: 'EAST BANK' },
  { x: -80, z: 74, name: 'INDIA GATE' },
];

// Keep district names clear of the market hideouts.
const coverDistricts = [
  { ...districts[0], x: -82, z: -31 },
  { ...districts[1], x: 82, z: 31 },
  districts[2],
];
const facingAngle = { north: 0, east: 90, south: 180, west: 270 };
const coverFootprints = (sites: typeof DELHI_HIDEOUTS) => sites.flatMap(h => h.walls.map(w =>
  `M${w.minX} ${w.minZ}H${w.maxX}V${w.maxZ}H${w.minX}Z`
)).join('');

function previewSpawn(id: PlayerId, infantry: boolean) {
  const [startX, startZ] = DELHI_ARENA.playerSpawn;
  const [x, z] = infantry ? INFANTRY_SPAWNS[id] :
    SQUAD_SPAWNS[id] ?? (id === 'p1' ? [startX, startZ] : [-startX, -startZ]);
  return { id, x, z, yaw: 0 };
}

function beamColor(drone: SurveillanceDrone) {
  return drone.tracking ? '#ff5340' : drone.id >= DRONE_COUNT ? '#c5a2ff' : '#ffdf44';
}

// Radar fixes stay put. Move only the callsigns when contacts bunch up, or
// when a centered label would fall outside the map.
function labelPositions(points: XzPoint[], self: XzPoint, cover: boolean, waypoint?: XzPoint, drones: XzPoint[] = []) {
  const labels: XzPoint[] = [];
  const occupied = [...points, ...drones, self, ...(cover ? coverDistricts : districts), { x: -164, z: -164 }];
  if (waypoint) occupied.push(waypoint);
  for (const point of points) {
    const x = Math.max(-146, Math.min(146, point.x));
    const offset = point.z > 0 ? 22 : -22;
    const choices = [
      { x, z: point.z + offset }, { x, z: point.z - offset },
      { x: point.x + 43, z: point.z }, { x: point.x - 43, z: point.z },
      { x, z: point.z + 42 }, { x, z: point.z - 42 },
    ];
    const clear = choices.filter(p => Math.abs(p.x) <= 146 && Math.abs(p.z) <= 165
      && occupied.every(q => Math.abs(q.x - p.x) > 40 || Math.abs(q.z - p.z) > 20)
      && labels.every(q => Math.abs(q.x - p.x) > 58 || Math.abs(q.z - p.z) > 18));
    const best = cover && clear.find(p => DELHI_HIDEOUTS.every(h =>
      Math.abs(h.x - p.x) > 35 || Math.abs(h.z - p.z) > 15));
    labels.push(best || clear[0] || choices[1]);
  }
  return labels;
}

export function CityMap({
  snapshot, playerId = 'p1', expanded, briefingFocus, waypoint, onPin, touch, previewInfantry = false, previewSquad = false, previewDuel = false,
}: Props) {
  const grid = useId();
  const cropSight = briefingFocus === 'player' ? 'url(#' + grid + '-bounds)' : undefined;
  const squad = snapshot ? snapshot.squad : previewSquad;
  const cover = snapshot ? hasHideouts(snapshot) : (previewSquad || previewDuel) && previewInfantry;
  const names = cover ? coverDistricts : districts;
  const sites = intactHideouts(snapshot?.buildings ?? []);
  const live = snapshot?.operation;
  const drones = snapshot?.drones;
  const duel = live && snapshot.arenaId === 'delhi' && snapshot.duelRole && !squad;
  const search = duel ? snapshot.duelSearch : undefined;
  const escort = duel && drones?.find(d => d.escort);
  const fleetSize = droneCount(snapshot?.generation ?? 1);
  const randomizedPreview = !snapshot && (previewSquad || previewDuel);
  const hunterId = snapshot ? snapshot.squadHunter : previewSquad ? HUNTER_ORDER[0] : undefined;
  const self = snapshot?.players.find(p => p.id === playerId) ?? previewSpawn('p1', previewInfantry);
  // A concealed rival provides an area, not a target. Keep his fix out of
  // the route planner, vision polygons and hunter rings as well as the dots.
  const contacts = search ? [] : snapshot ? snapshot.players.flatMap(p => {
    const fix = live ? p : snapshot.radar?.[p.id];
    return p.id !== playerId && p.lives && fix ? [{ x: fix.x, z: fix.z, id: p.id }] : [];
  }) : randomizedPreview ? [] : SQUAD_IDS.slice(1, 2).map(id => previewSpawn(id, previewInfantry));
  const range = (point: XzPoint) => Math.hypot(point.x - self.x, point.z - self.z);
  const signal = contacts.sort((a, b) => range(a) - range(b))[0];
  const markers = contacts.map(contact => ({ ...contact, unit: squad ? specialist(contact.id) : undefined }));
  const hunter = markers.find(contact => contact.id === hunterId);
  const labels = expanded && squad ? labelPositions(markers, self, cover, waypoint, drones) : [];
  const description = (search ? 'A dashed red circle marks your rival’s last known area, not an exact position.'
    : live ? 'Colored cones show enemy sight. White rings mark hunters.'
    : randomizedPreview ? 'Starting positions change every deployment.' : squad
    ? 'Colored dots mark ' + (snapshot ? 'last radar fixes' : 'starting positions') + ': '
      + (markers.map(m => m.unit?.name).join(', ') || 'none') + '.'
      + (hunter ? ' The white ring marks the active hunter, ' + hunter.unit?.name + '.' : '')
    : snapshot ? 'Red dots mark your rivals’ last known positions.' : 'Red dots mark rival starting positions.')
    + (cover ? ' Teal brackets mark hideouts and open toward the entrance.' : '')
    + (escort ? ' White brackets mark the escort drone.' : '')
    + (drones ? ' Active drones: ' + drones.length + ' of ' + fleetSize
      + '. Rings mark responding drones. Red beams indicate tracking.'
      + (fleetSize > DRONE_COUNT ? ' Violet chevrons mark fast roaming drones.' : '') : '');
  const age = snapshot?.radar ? snapshot.time - snapshot.radar.time : 0;
  const goal = waypoint ?? signal;
  const route = snapshot && goal ? delhiRoute(self, goal, snapshot.buildings, cover) : [];
  const pin = route[route.length - 1];
  const size = DELHI_LIMIT * 2;
  const pick = (e: MouseEvent<SVGSVGElement>) => {
    if (!onPin) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const goal = {x: ((e.clientX-rect.left)/rect.width - 0.5)*size, z: ((e.clientY-rect.top)/rect.height - 0.5)*size};
    // The marker is larger than the doorway. Route to the protected side
    // of the opening, never the wall or the street just outside.
    let target = goal;
    if (cover) {
      let nearest = touch ? 13 : 9;
      for (const h of sites) {
        const distance = Math.hypot(h.x - goal.x, h.z - goal.z);
        if (distance >= nearest) continue;
        nearest = distance;
        target = h.pocket;
      }
    }
    const path = delhiRoute(self, target, snapshot?.buildings, cover);
    if (path.length) onPin(path[path.length - 1]);
  };
  return <div className={'city-map' + (expanded ? ' expanded' : '')} data-focus={briefingFocus}>
    <svg viewBox="-176 -176 352 352" onClick={pick} style={{cursor:onPin?'crosshair':undefined}}
      role="img" aria-label={'Delhi street map. ' + (randomizedPreview ? '' : snapshot ? 'You are the gold arrow. ' : 'The gold arrow marks your start. ') + description}>
      <defs><pattern id={grid} width={44} height={44} patternUnits="userSpaceOnUse">
        <path d="M0 44V0H44" stroke="#fff" opacity=".18" fill="none" strokeWidth="1"/>
      </pattern>
        {cropSight && <clipPath id={grid + '-bounds'}><rect x="-176" y="-176" width={size} height={size}/></clipPath>}
      </defs>
      <rect x="-176" y="-176" width={size} height={size} fill="#202527"/>
      <path d="M-18 -176V176H18V-176" fill="#24516b" stroke="#71a1b6" strokeWidth="1"/>
      {DELHI_ARENA.bridges.map(b => <rect key={b.minZ} x={-19} y={b.minZ} width={38} height={b.maxZ-b.minZ} fill="#a3a9a2"/>)}
      <path d="M-176 0H176 M-176 -108H176 M-176 108H176 M-28 -176V176 M28 -176V176 M-80 -176V176 M80 -176V176" stroke="#ebebe2" opacity=".23" strokeWidth="2" strokeDasharray="6 4"/>
      {delhiWalls(snapshot?.buildings ?? []).map(b => <rect key={b.id} x={b.minX} y={b.minZ}
        width={b.maxX-b.minX} height={b.maxZ-b.minZ} fill="#545858" stroke="#818682" strokeWidth="1"/>)}
      <rect x="-176" y="-176" width={size} height={size} fill={'url(#'+grid+')'}/>
      {expanded && drones && <path d="M-176 0H176 M0 -176V176" stroke="#f4d897" opacity=".55"
        strokeWidth="1.2" strokeDasharray="3 5"/>}
      {cover && <g className="city-cover" fill="none" stroke="currentColor">
        {expanded && <path d={coverFootprints(sites)} fill="currentColor" opacity=".62" strokeWidth=".45"/>}
        {sites.map(h => (expanded || range(h) <= 80) &&
          <path key={h.id} transform={`translate(${h.x} ${h.z}) rotate(${facingAngle[h.facing]})`}
            d={expanded ? 'M-6 -5V5H6V-5' : 'M-7 -6V6H7V-6'} strokeWidth={expanded ? 2 : 4.5}/>)}
      </g>}
      {live && !search && snapshot.players.slice(1).map(p => {
        const fan = sightFan(p, snapshot, expanded ? 30 : 12);
        const tint = snapshot.hunters?.includes(p.id) ? '#ff5540' : squad ? specialist(p.id)?.color : '#ff7656';
        return fan.length > 0 && <polygon className="sight-cone" key={p.id} clipPath={cropSight} fill={tint} fillOpacity=".32"
          stroke={tint} strokeOpacity=".8" strokeWidth={expanded ? .65 : 1.25} strokeLinejoin="round"
          points={fan.map(v => v.x.toFixed(1) + ',' + v.z.toFixed(1)).join(' ')}/>;
      })}
      {live && !search && snapshot.players.slice(1).filter(p => !p.lives && p.id !== snapshot.carrying).map(p =>
        <path key={p.id} d="M-4 -4L4 4M4 -4L-4 4" transform={`translate(${p.x} ${p.z})`} stroke="#c5c3b5" strokeWidth="2"/>)}
      {expanded && <g className="city-names" textAnchor="middle">
        {names.map(({ x, z, name }) => <text key={name} x={x} y={z}>{name}</text>)}
        <text transform="rotate(-90) translate(54 3)">YAMUNA</text>
      </g>}
      {route.length>0 && <polyline fill="none" points={route.map(p => p.x+','+p.z).join(' ')}
        stroke={waypoint ? '#7ce4ff' : '#ffd26b'} strokeWidth={expanded ? 2.3 : 4} strokeDasharray="7 4"/>}
      {waypoint && pin && <path transform={'translate('+pin.x+' '+pin.z+')'} d="M0 -8 7 0 0 8 -7 0Z" fill="#7ce4ff" stroke="#0a1721" strokeWidth="2"/>}
      {snapshot && drones?.map(drone => <g key={drone.id} stroke={beamColor(drone)}>
        <polygon className="drone-cone" clipPath={cropSight} fill={beamColor(drone)} fillOpacity=".56"
          strokeWidth={expanded ? 1.25 : 2.6} strokeLinejoin="round"
          points={droneFan(snapshot, drone, expanded ? 48 : 16).map(p => p.x.toFixed(1) + ',' + p.z.toFixed(1)).join(' ')}/>
        {litSkylights(snapshot, drone).map((rect, i) => <rect key={i} className="skylight-scan" x={rect.minX}
          y={rect.minZ} width={rect.maxX - rect.minX} height={rect.maxZ - rect.minZ} fill="#fff8e0"
          strokeWidth={expanded ? 1 : 3}/>)}
      </g>)}
      {search && <SearchArea area={search} expanded={expanded} self={self} drones={drones} waypoint={waypoint}/>}
      {!live && (!squad || snapshot) && markers.map(({ id, x, z, unit }) => <circle key={id} cx={x} cy={z}
        r={13 + age*7} stroke={unit?.color ?? '#ff5543'} strokeWidth="3"
        opacity={Math.max(0,1-age/DELHI_SWEEP_SECONDS)} fill="none"/>)}
      {markers.map(({ id, x, z, unit }) => <circle key={id} className="map-contact" cx={x} cy={z}
        r={live ? expanded ? 5 : 6 : expanded ? 6 : 9} fill={unit?.color ?? '#ff493c'} stroke={unit ? '#101416' : '#ffded4'} strokeWidth="1.7"/>)}
      {markers.filter(m => snapshot?.hunters?.includes(m.id) || m.id === hunterId).map(hunter =>
        <g key={hunter.id} transform={'translate('+hunter.x+' '+hunter.z+')'} fill="none">
        <circle r={expanded ? 10 : 15} stroke="#101416" strokeWidth={expanded ? 4 : 7}/>
        <circle r={expanded ? 10 : 15} stroke="white" strokeWidth={expanded ? 2 : 3.5}/>
      </g>)}
      {labels.map(({ x, z }, i) => <g key={markers[i].id} transform={'translate('+x+' '+z+')'} className="city-callsign">
        <rect x="-28" y="-8" width="56" height="16" rx="2" fill="#0b1014"/>
        <text y="4" textAnchor="middle" fill={markers[i].unit?.color}>{markers[i].unit?.name}</text>
      </g>)}
      {drones?.map(drone =>
        <g key={drone.id} className="map-drone" transform={'translate('+drone.x+' '+drone.z+') scale('+(expanded ? .85 : 1.3)+')'}
          fill="#121617" stroke={beamColor(drone)} strokeWidth="2">
          {escort === drone && <path className="map-escort" fill="none" stroke="#fff"
            strokeWidth={expanded ? 2.5 : 3.5} d="M-5 -13H-13V-5 M5 -13H13V-5 M-13 5V13H-5 M13 5V13H5"/>}
          {drone.mode === 'responding' && <circle className="drone-responder" r="13" fill="none" strokeDasharray="6 4"/>}
          {drone.id >= DRONE_COUNT
            ? <g className="map-roamer">
              <path d="M0 -10L9 -5V5L0 10L-9 5V-5Z"/>
              <path d="M-5 -1L0 -5L5 -1M-5 5L0 1L5 5" fill="none" strokeWidth="2.5"/>
            </g>
            : <>
              <path d="M-5 -5L5 5M5 -5L-5 5" strokeWidth="4"/>
              {[-1,1].flatMap(x => [-1,1].map(z => <circle key={x+3*z} cx={5*x} cy={5*z} r="3.5"/>))}
            </>}
        </g>)}
      {briefingFocus && <g pointerEvents="none" fill="none" strokeWidth="1.7" className="map-locators">
        {briefingFocus === 'patrol' && search &&
          <circle cx={search.x} cy={search.z} r={search.radius} stroke="#ff6d56"/>}
        {briefingFocus === 'patrol' && markers.map(({ id, x, z, unit }) =>
          <circle key={id} cx={x} cy={z} r="10" stroke={unit?.color ?? '#ff6d56'}/>)}
        {briefingFocus === 'drone' && drones?.map(({ id, x, z }) =>
          <circle key={id} cx={x} cy={z} r="14" stroke="#ffdf44"/>)}
      </g>}
      {briefingFocus === 'player' && <PlayerLocator x={self.x} z={self.z}/>}
      {!randomizedPreview && <g transform={'translate('+self.x+' '+self.z+') rotate('+(-self.yaw*180/Math.PI)+')'}>
        {!live && <path d="M0 0 -25 -52 Q0 -62 25 -52Z" fill="#ffe187" opacity=".27"/>}
        <path className="map-player" d="M0 -15 11 11 0 6 -11 11Z" stroke="#191a17" fill="#ffbf32" strokeWidth="2"
          transform={briefingFocus === 'player' ? undefined : cover ? (expanded ? 'scale(.56)' : 'scale(.8)') : undefined}/>
      </g>}
    </svg>
    <b>N</b>
    {snapshot && !expanded && <div className="radar-label"><span>{!touch && <>M &nbsp; </>}MAP</span>
      {drones ? <span className={drones.length ? 'fleet-count' : 'fleet-count clear'}>UAV {drones.length}/{fleetSize}</span>
        : live ? <span>LIVE SIGHT</span> : signal ? <span>SCAN {Math.max(0, DELHI_SWEEP_SECONDS-age).toFixed(1)}s</span> : 'STANDBY'}
    </div>}
  </div>;
}

function SearchArea({ area, expanded, self, drones = [], waypoint }: {
  area: NonNullable<OnlineSnapshot['duelSearch']>; expanded?: boolean;
  self: XzPoint; drones?: XzPoint[]; waypoint?: XzPoint;
}) {
  const { x, z, radius } = area;
  const dx = Math.max(-128, Math.min(128, x)) - x;
  const dy = (radius + 16) * (z > 0 ? -1 : 1);
  // Leave room for the escort, the player and a manually placed pin. This
  // calculation deliberately has no access to the hidden rival's position.
  const tagY = expanded && [dy, -dy].find(y =>
    Math.abs(z + y) < 164 && [self, waypoint, ...drones].every(p =>
      !p || Math.abs(p.x - x - dx) > 56 || Math.abs(p.z - z - y) > 23));
  return <g className="map-search" pointerEvents="none" transform={`translate(${x} ${z})`}>
    <circle r={radius} fill="#ff4431" fillOpacity=".28" stroke="#240e0f" strokeWidth={expanded ? 3 : 6}/>
    <circle className="search-boundary" r={radius} fill="none" stroke="#ff725e"
      strokeWidth={expanded ? 2 : 5} strokeDasharray={expanded ? '6 3' : '11 5'}/>
    {tagY && <g transform={`translate(${dx} ${tagY})`}>
      <rect x="-44" y="-10" width="88" height="20" rx="2" fill="#180d0e"/>
      <text textAnchor="middle" y="5" fill="#ff8878">LAST KNOWN</text>
    </g>}
  </g>;
}

// Keep the tag upright and toward the map interior, even at a corner spawn.
function PlayerLocator({ x, z }: XzPoint) {
  const dx = Math.max(-145, Math.min(145, x)) - x;
  const dy = z > 0 ? -42 : 42;
  return <g className="map-you" transform={`translate(${x} ${z})`} pointerEvents="none"
    fill="#ffbf32" stroke="#ffbf32" strokeWidth="2">
    <circle className="map-ping" r="19" fill="none"/>
    <line x2={dx} y2={dy} strokeWidth="3"/>
    <circle r="18" fill="#101416" />
    <rect x={dx - 27} y={dy - 12} width="54" height="24" rx="3" stroke="#101416"/>
    <text x={dx} y={dy + 6} fill="#101416" stroke="none" textAnchor="middle">YOU</text>
  </g>;
}
