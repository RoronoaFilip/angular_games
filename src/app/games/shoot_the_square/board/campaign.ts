/** [level name, boss name, accent colour, new enemy, boss trick] */
export const LEVELS: [string, string, string, string, string][] = [
  ['Outer Rim', 'Command Ship', '#ff3f9f', 'Drone', 'Aimed volleys'],
  ['Ion Drift', 'Cyclone', '#b56cff', 'Weaver', 'Spiral fire'],
  ['Iron Belt', 'Bulwark', '#6d8dff', 'Shielder', 'Hit it only when the shield drops'],
  ['Swarm Nest', 'Hive Mother', '#c7ff38', 'Splitter', 'Launches escorts'],
  ['Rift', 'Phase Stalker', '#38ffd0', 'Blinker', 'Teleports and bursts'],
  ['Dead Zone', 'Minelord', '#ffd23f', 'Minelayer', 'Seeds mines'],
  ['Red Corridor', 'Lancer', '#ff4b4b', 'Charger', 'Watch the beam warning'],
  ['Hall of Mirrors', 'Mirage', '#e9f6ff', 'Mirror', 'Only the flickering core is real'],
  ['Event Horizon', 'Singularity', '#ff8a2a', 'Warden', 'Pulls you in; find the ring gap'],
  ['Throne', 'Overlord', '#ff2ad4', 'Phantom', 'Cycles through old tricks'],
];
export const PERKS = [
  { id: 'spread', name: 'Spread Shot', text: 'Two extra angled lasers' },
  { id: 'rapid', name: 'Rapid Fire', text: 'Fire much faster' },
  { id: 'pierce', name: 'Piercing', text: 'Shots pass through one more target' },
  { id: 'homing', name: 'Seekers', text: 'Shots curve toward enemies' },
  { id: 'damage', name: 'Heavy Rounds', text: '+50% damage' },
  { id: 'blast', name: 'Explosive Tips', text: 'Hits damage nearby enemies' },
  { id: 'wing', name: 'Wingmen', text: 'Side drones that shoot with you' },
  { id: 'shield', name: 'Deflector', text: 'A shield that recharges' },
  { id: 'hull', name: 'Reinforced Hull', text: '+1 maximum hull' },
  { id: 'focus', name: 'Focus Drive', text: 'Hold Shift or right-click: slow, precise, tiny hitbox', once: true },
  { id: 'graze', name: 'Daredevil', text: 'Near misses recharge abilities', once: true },
  { id: 'polarity', name: 'Polarity', text: 'Q swaps colour; absorb matching bullets to launch missiles', once: true },
];
/** Owning both upgrades unlocks the fusion. */
export const FUSIONS = [
  { name: 'Missile Swarm', a: 'spread', b: 'homing' },
  { name: 'Rail Bomb', a: 'pierce', b: 'blast' },
  { name: 'Guard Drones', a: 'wing', b: 'shield' },
];
/** Ability N is granted by boss N. */
export const ABILITIES = [
  { name: 'Nova', cd: 14 }, { name: 'Phase', cd: 16 }, { name: 'EMP', cd: 20 },
  { name: 'Missiles', cd: 12 }, { name: 'Slow Time', cd: 22 }, { name: 'Mega Beam', cd: 20 },
  { name: 'Repair', cd: 45 }, { name: 'Reflect', cd: 18 }, { name: 'Overdrive', cd: 22 },
];
/** One hull outline per enemy type, in radius units. */
export const HULLS = [
  '0,1 -.4,.3 -1,.7 -.7,-.4 0,-1 .7,-.4 1,.7 .4,.3', '0,1 -1,-.2 -.3,-.2 0,-1 .3,-.2 1,-.2',
  '-1,-.5 1,-.5 .7,.5 0,1 -.7,.5', '-1,0 -.5,-.9 0,-.2 .5,-.9 1,0 0,1', '0,-1.2 .5,0 0,1.2 -.5,0',
  '-.6,-.9 .6,-.9 1,0 .6,.9 -.6,.9 -1,0', '0,1.3 -.8,-.8 0,-.3 .8,-.8', '-1,-1 0,-.3 1,-1 .5,0 1,1 0,.3 -1,1 -.5,0',
  '0,-1 .9,-.3 .6,.8 -.6,.8 -.9,-.3', '0,1 -.9,.5 -.4,0 -.9,-.7 0,-.4 .9,-.7 .4,0 .9,.5',
].map(s => s.split(' ').map(p => p.split(',').map(Number)));
export const ICONS: Record<string, string> = {
  spread: '🔱', rapid: '⏩', pierce: '📌', homing: '🧲', damage: '🔨', blast: '💣', wing: '🛸', shield: '🛡️', hull: '❤️',
  focus: '🎯', graze: '😈', polarity: '☯️', Nova: '💥', Phase: '👻', EMP: '⚡', Missiles: '🚀', 'Slow Time': '⏳',
  'Mega Beam': '🔆', Repair: '🔧', Reflect: '🪞', Overdrive: '🔥',
};
/** Which boss appears at each level. Spiral and shield bosses come late. */
export const ORDER = [ 0, 4, 3, 5, 6, 7, 1, 2, 8, 9 ];
