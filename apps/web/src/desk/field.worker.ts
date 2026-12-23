import { Exercise, type Command, type Result } from './engine.js';

function send(result: Result) {
  postMessage(result);
}
let game: Exercise | undefined;
self.onmessage = ({ data }: { data: Command }) => {
  try {
    if (data.type === 'start') {
      game = new Exercise(data.setup, (tick, from, target, battle) =>
        send({ type: 'loading', tick, from, target, battle }),
      );
      send({ type: 'state', state: game.state() });
      return;
    }
    if (!game) throw Error('Begin a new exercise.');
    if (data.type === 'plan')
      send({ type: 'state', state: game.choose(data.version, data.slot, data.index) });
    else if (data.type === 'tactic') send({ type: 'state', state: game.tryTactic(data.version, data.index) });
    else if (data.type === 'pair') send({ type: 'state', state: game.restorePair(data.version) });
    else if (data.type === 'standing') send({ type: 'state', state: game.standing(data.version, data.rule) });
    else if (data.type === 'issue') send({ type: 'state', state: game.issue(data.version, data.advance) });
    else if (data.type === 'reset') send({ type: 'state', state: game.reset(data.version) });
    else if (data.type === 'return') send({ type: 'state', state: game.original(data.version) });
    else if (data.type === 'test') send({ type: 'state', state: game.testReply(data.version, data.pick) });
    else if (data.type === 'baseline') {
      const saved = game.undo(data.version);
      const reset = game.reset(saved.version);
      send({ type: 'state', state: game.issue(reset.version, 'end') });
    } else if (data.type === 'undo') send({ type: 'state', state: game.undo(data.version) });
    else throw Error('Unknown order.');
  } catch {
    if (
      (data.type === 'test' || data.type === 'standing' || data.type === 'tactic' || data.type === 'pair') &&
      game
    ) {
      send({
        type: 'test-failed',
        message:
          data.type === 'standing'
            ? 'These battles could not be matched. Your orders are still available.'
            : 'That alternate decision could not be verified. Your two attempts are still available.',
      });
      return;
    }
    game = undefined;
    send({
      type: 'failed',
      message:
        'The exercise stopped because the game could not confirm that order. Start again to return to the original position.',
    });
  }
};
