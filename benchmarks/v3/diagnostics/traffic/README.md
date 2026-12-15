# Reproducing the jam

These development screens led to the per-person audit. They predate its thresholds. Both include work in progress, so the base commit and source fingerprint in each file are distinct. The scenario metadata and code differ between screens. Use the frozen panel and paired mechanism tests for regression, and these records to inspect the symptoms.

- At the gate the visitors won in both screens. The first screen has no returning visitor passage and a 163-second stall. With lanes reserved for return traffic, 488 reverse passages occur before the score ends the game. Neither screen had a visitor at the distant exit when play ended.
- At the river nobody on the visiting side left in the first screen despite some reverse traffic. With a queue for each crossing and a temporary return lane, 500 left. Some never needed to cross back. Event counts include repeated passage by the same person and unrelated groups.
- The old peak queue recorded only enclosed terrain. Ignore the zero river value. The frozen audit counts waiting groups on both boards.

The focused tests in `tests/v3-counterflow.test.ts` include timed reverse orders, simultaneous incoming traffic and an exact rewind on both boards.
