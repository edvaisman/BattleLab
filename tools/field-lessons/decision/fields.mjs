// Only prompts and intent belong here. No result or future report is
// needed to draw the briefing or enable the two offered choices.
export const fields = {
  flank: {
    title: 'Contact on the right',
    short: 'First contact',
    place: 'Contested Ridge',
    opposition: 'Daring',
    seat: 1,
    tick: 920,
    prompt:
      'The right outriders have made contact just outside the objective. Your army is already contesting the ground. What should the right wing do?',
    options: [
      ['protect', 'Protect the right', 'Shorten the line and brace for the attack.', 2],
      ['press', 'Press the right', 'Send the wing forward to challenge the approach.', 2],
    ],
  },
  ridge: {
    title: 'Where to brace',
    short: 'The line',
    place: 'Contested Ridge',
    opposition: 'Daring',
    seat: 1,
    tick: 720,
    local: true,
    prompt:
      'The General wants the left protected. Your outriders report contact. Where should the spears stand while the archers cover them?',
    options: [
      ['near', 'Brace on the near edge', 'Keep the spears closer to home.', 0],
      ['combine', 'Hold farther forward', 'Move the spears up under covering fire.', 0],
    ],
  },
  valley46: {
    title: 'Across the valley',
    short: 'The valley',
    place: 'Wooded Valley',
    opposition: 'Disciplined',
    seat: 0,
    tick: 920,
    prompt:
      'The latest report concerns the left. The right has a chance to move. You want control of the objective with as few losses as possible.',
    options: [
      ['press', 'Press the right', 'Send mounted troops around the flank.', 2],
      ['protect', 'Protect the right', 'Shorten the line and hold with spears.', 2],
    ],
  },
  return: {
    title: 'The first approach',
    short: 'The approach',
    place: 'Contested Ridge',
    opposition: 'Daring',
    seat: 1,
    tick: 420,
    local: true,
    prompt:
      'The General wants the right protected. No contact has reached headquarters. Should you commit the spears alongside the mounted troops?',
    options: [
      ['sweep', 'Screen with riders', 'Keep the spears on their current orders.', 2],
      ['near', 'Add the spears', 'Bring the spears up to brace on the near edge.', 2],
    ],
  },
  turn: {
    title: 'Three minutes in',
    short: 'Late attack',
    place: 'Contested Ridge',
    opposition: 'Trained pair',
    seat: 0,
    tick: 3620,
    lab: true,
    prompt:
      'The objective is still contested. The wardens have reported contact. You have one review to choose where to press.',
    options: [
      ['left', 'Keep pressing left', 'Stay with the current direction of attack.', 0],
      ['center', 'Shift to the center', 'Move the main effort to the middle.', 1],
    ],
  },
  steppe: {
    title: 'Open ground',
    place: 'Open Steppe',
    opposition: 'Daring',
    seat: 0,
    tick: 920,
    prompt:
      'The last sighting came from the left. Your opponent has 12.3 seconds of control and you have none. How should the right wing help?',
    options: [
      ['press', 'Press the right', 'Advance from the right to contest the objective.', 2],
      ['protect', 'Protect the right', 'Brace and secure the approach on the right.', 2],
    ],
  },
  gap: {
    title: 'The right wing again',
    short: 'The return',
    place: 'Contested Ridge',
    opposition: 'Balanced',
    seat: 0,
    tick: 920,
    prompt:
      'You are back on the Ridge at 46 seconds. You face Balanced from the other side. Can the right wing afford to advance?',
    options: [
      ['protect', 'Protect the right', 'Shorten the line and brace for the attack.', 2],
      ['press', 'Press the right', 'Push forward to contest the objective.', 2],
    ],
  },
};
export const keys = Object.keys(fields);
