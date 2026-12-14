import { Playback, type Command } from './playback.js';

const engine = new Playback((frame) => self.postMessage(frame, { transfer: [frame.buffer] }));
self.onmessage = (event: MessageEvent<Command>) => engine.command(event.data);
