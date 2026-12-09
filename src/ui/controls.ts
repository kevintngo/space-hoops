// What every control does, written once: the controls screen lists it all, the hints pick from it. A key cap is a
// short label; a row may have several caps (`or` between them), or a chord written as one string ('W A S D').

// (a row with no caps is a line of the rules: its words take the whole width)
export interface Row { caps: string[]; what: string; more?: string; /** between the caps: 'or' (either does it) or '/' (one each way) */ join?: string }
export interface Group { title: string; rows: Row[] }

/** The one-on-one rules, short: on both pages. */
const RULES: Group = { title: 'Rules', rows: [
  { caps: [], what: 'First to 11', more: 'a basket is 2, or 3 from beyond the arc' },
  { caps: [], what: 'The game starts with a check' },
  { caps: [], what: 'Scored on? Your ball' },
  { caps: [], what: 'Take it back', more: 'after a defensive rebound, a steal or a recovered block, take the ball beyond the arc before you shoot' },
  { caps: [], what: '24-second shot clock' },
  { caps: [], what: 'Out of bounds', more: 'the other side’s ball' },
  { caps: [], what: 'No fouls' },
] };

export const KEYBOARD: Group[] = [
  { title: 'Move', rows: [
    { caps: ['W A S D', 'Arrows'], what: 'Move', more: 'forward is away from the camera' },
    { caps: ['Shift'], what: 'Sprint', more: 'hold while moving' },
  ] },
  { title: 'Score', rows: [
    { caps: ['E'], what: 'Shoot', more: 'hold, let go in the green window of the meter beside him' },
    { caps: ['Space'], what: 'Dunk or lay-up', more: 'near the rim; a jump anywhere else' },
  ] },
  { title: 'Handle', rows: [
    { caps: ['Z', 'C'], join: '/', what: 'Crossover', more: 'ball to the left / right hand' },
    { caps: ['Z', 'C'], join: '/', what: 'Hesitation', more: 'the hand the ball is already in' },
    { caps: ['Z', 'C'], join: '/', what: 'Spin', more: 'the same hand twice, quickly' },
    { caps: ['X'], what: 'Step back' },
    { caps: ['R'], what: 'Pump fake' },
  ] },
  { title: 'Defence', rows: [
    { caps: ['E', 'Space'], what: 'Jump to contest or block', more: 'when he has the ball' },
    { caps: ['Z', 'C'], join: '/', what: 'Reach for a steal', more: 'left / right hand; miss and you are beaten for a moment' },
    { caps: ['W A S D'], what: 'Stay between him and the rim', more: 'slows his drive and takes away the dunk' },
  ] },
  { title: 'Camera and game', rows: [
    { caps: ['Drag'], what: 'Look around', more: 'hold the mouse button and drag' },
    { caps: ['Wheel'], what: 'Camera nearer / farther' },
    { caps: ['Esc', 'P'], what: 'Pause menu' },
  ] },
  RULES,
];

export const TOUCH: Group[] = [
  { title: 'Touch', rows: [
    { caps: ['Left thumb'], what: 'Move', more: 'touch and push anywhere on the left' },
    { caps: ['Run'], what: 'Sprint', more: 'hold' },
    { caps: ['Shoot'], what: 'Shoot', more: 'hold, let go in the green window of the meter' },
    { caps: ['Jump'], what: 'Dunk or lay-up', more: 'near the rim; a jump anywhere else' },
    { caps: ['◀', '▶'], join: '/', what: 'Crossover / hesitation / spin', more: 'as Z and C' },
    { caps: ['Back'], what: 'Step back' },
    { caps: ['Fake'], what: 'Pump fake' },
    { caps: ['Drag'], what: 'Look around', more: 'drag anywhere on the right' },
    { caps: ['II'], what: 'Pause menu' },
  ] },
  { title: 'Defence', rows: [
    { caps: ['Shoot', 'Jump'], what: 'Jump to contest or block', more: 'when he has the ball' },
    { caps: ['◀', '▶'], join: '/', what: 'Reach for a steal', more: 'left / right hand; miss and you are beaten for a moment' },
    { caps: ['Left thumb'], what: 'Stay between him and the rim', more: 'slows his drive and takes away the dunk' },
  ] },
  RULES,
];

/** A key cap, as markup. */
export function cap(label: string): string {
  return `<kbd class="cap${label.length > 2 ? ' wide' : ''}">${label}</kbd>`;
}
/** A row's caps, with "or" between them. */
export function caps(row: Row): string {
  return row.caps.map(cap).join(`<span class="or">${row.join ?? 'or'}</span>`);
}
