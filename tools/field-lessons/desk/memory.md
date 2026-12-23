# Replay one choice made from memory

[Open the Ridge exercise](https://battlelab-v3-playtest.edvaisman.chatgpt.site/desk.html?field=v3_contested_ridge&side=0&start=920&seed=19000000&rival=balanced-v1). Both armies start with 1,500 people. You command Vermilion against Balanced.

1. At 0:46 choose **Reinforce right**. Leave all commander choices alone. Choose **Finish battle** and send the order.
2. Select **What did memory change?** and **1:11 · Center commander**. Open **How we checked**. The commander made three earlier choices. A copy with the current report alone chooses **Combine arms**. Giving it the observation at 0:51 first restores **Hold near edge**. Adding the observations at 0:41 and 0:01 in time order leaves that choice in place.
3. Select **Try Combine arms**. Follow the Reserve Spears and Right Archers using the two replays. Return to the original result or undo to play a different turn.

The General protects the center at 1:11 in both games. The Right Archers receive the same order to cover the Reserve Spears. The commander changes just one new assignment. With the original decision, the Reserve Spears are told to brace at (7.04, 26.88) metres. With the alternative they keep their earlier destination (7.04, −3.84). They are still moving in both games.

| Game clock | What the two runs show |
| --- | --- |
| 1:11.25 | First sampled position difference, in both formations. |
| 1:26 | The alternative General now gives the Reserve Spears the same destination the original chose 15 seconds earlier. Their centers are only 24 cm apart. |
| 1:36.70 | First difference in people alive, in the opposing Left Spears. |
| 2:01.40 | First difference in accumulated control, on the opposing side. |
| 2:06 | Against the alternative, Balanced orders its Left Spears to brace and Left Outriders to screen. Against the original it issues neither assignment. The friendly Reserve Spears are now 11.32 m apart across the two runs. |

| Center choice | Control, seconds | Our casualties | Our withdrawals | Finish |
| --- | ---: | ---: | ---: | ---: |
| Hold near edge | 87.20–120 | 1,043 | 93 | 6:56.25 |
| Combine arms | 120–105 | 830 | 0 | 5:06.55 |

The experiment changes one accepted decision and keeps the network's real next memory. All later decisions are free to change. The difference includes downstream reactions on both sides. These selected examples can identify an intervention worth trying. They cannot establish a general advantage to erasing memory, infer an opponent's intention or tell us which detail the network encoded.

## Try a much smaller change

[Open Wooded Valley](https://battlelab-v3-playtest.edvaisman.chatgpt.site/desk.html?field=v4_wooded_valley&side=1&start=720&seed=19010002&rival=balanced-v1) as Indigo. At 0:36 leave the recommendation alone and advance five seconds if needed. At 0:41 choose **Reinforce left**, keep the commanders' recommendations and finish. Open the memory test at **1:36 · Left commander**. With zero through three earlier observations the copy picks **Spread out**. With four through eight it picks **Hold near edge**. Try the spread order. One archer post moves 96 cm. The two games have the same sampled positions, headcounts, control, opposing assignments and ending. Both lose with 973 casualties.

See the [two independent traces](../../../benchmarks/v3/standing-orders/memory/README.md) and the [main exercise](README.md).

## How the check works

The worker records each neural decision separately by army and commander slot. It stores only the observations consumed by the model, available choices, actual selections and incoming and outgoing memory. A forced menu does not update memory. A player override can change an earlier selection while keeping the real recurrent update. Speculation and undo roll back the log. A commander can receive a different roster without becoming a different slot.

Only after an official ending does the worker check the player's subsequent automatic decisions. It keeps cases where the current observation with empty memory would select a different legal option and that index changes real assignments. It reconstructs held inputs from the consultation and matches the original assignments to accepted orders. It checks the complete trajectory against saved recurrent states and replays every possible number of most recent observations in chronological order. A longer history can reverse a choice again, so the display uses the shortest length after which **every** longer tested length matches. Earlier choices are labels for the player. They are never supplied as extra inputs.

The comparison repeats the player's original decision. At the tested review it substitutes only the menu index and verifies the first change in assignments and the common prefix. A separate world runs to the official ending. Returning restores the original result. During active play the worker sends no history, alternative reports, raw observations or neural states to the UI. There is no network training in the player.
