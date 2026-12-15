# Historical Scenarios Dossier (V1)

BattleLab treats every historical scenario as a **transparent hypothesis space**, never as historical proof. Each built-in scenario explicitly separates four layers of knowledge:

---

## 1. Cannae-Inspired Envelopment (`cannae_inspired`)

- **Documented Historical Facts**:
  - Fought in 216 BCE between the Roman Republic and Hannibal’s Carthaginian coalition near the Aufidus river in Apulia.
  - Primary classical narratives (Polybius, Livy) agree on Hannibal deploying a forward-bowed center of lighter allied infantry anchored by heavy Libyan infantry on the flanks and strong cavalry wings, culminating in a double envelopment.
- **Disputed Historical Claims**:
  - Total army sizes remain debated (ancient figures range around ~50,000 Carthaginian vs ~80,000 Roman; V1 scales the tactical proportions to ~2,400 individually simulated soldiers for smooth browser observation).
  - Whether the center withdrawal was a tightly choreographed maneuver or controlled yielding under pressure is still debated.
- **Reasonable Reconstruction Choices**:
  - Wide flanking stances (`flank_left` / `flank_right`) on Libyan spear blocks and cavalry wings paired with a holding light-infantry center allow double encirclement to emerge organically.
- **Pure Game Abstractions**:
  - All combat damage curves, stamina depletion, morale contagion radii, and cohesion spring constants are simplified mathematical parameters inspectable and editable in the **Assumptions** panel.

---

## 2. Battle at the River Crossings (`granicus_river`)

- **Documented Historical Facts**:
  - Contested river crossings (e.g., Granicus, 334 BCE) create extreme tactical friction: water depth slows cohesion, steep banks break cavalry momentum, and defenders exploit narrow chokepoints.
- **Disputed Historical Claims**:
  - Ancient accounts (Arrian vs Diodorus) disagree on crossing timing, river bank steepness, and exact cavalry-versus-infantry sequencing.
- **Reasonable Reconstruction Choices**:
  - Winding deep river channel crossed by one central bridge and two shallow stone fords forces formations to funnel through chokepoints while bowmen contest the banks.
- **Pure Game Abstractions**:
  - Deep water is treated as an impassable barrier; shallow fords apply a fixed `0.58×` movement multiplier.

---

## 3. Siege of the Ridge Fortress and Grand Siege (`hilltop_siege`, `siege_10k`)

- **Documented Historical Facts**:
  - Elevated masonry fortifications confer substantial defensive leverage via slope exhaustion, elevated missile reach, and restricted assault approaches.
- **Disputed Historical Claims**:
  - Historical torsion artillery (onagers, mangonels) effectiveness against thick curtain masonry versus wooden gates varied widely across regions and centuries.
- **Reasonable Reconstruction Choices**:
  - Both invented rosters start the garrison inside a four-sided enclosure. The game awards openings for damage to the gate and adjoining wall, then puts the siege group on standby. Groups share lanes through wide openings.
- **Pure Game Abstractions**:
  - The game compresses time and assigns abstract health to walls. A force without siege units can claim the gate by occupying its approach. Grand Siege uses an invented 5,000 per side to stress the simulation.

---

## 4. Ambush in the Wooded Valley (`teutoburg_ambush`)

- **Documented Historical Facts**:
  - Stretched marching columns traversing forested defiles suffer rapid command fragmentation and severe flanking shocks when struck from elevated woodland cover.
- **Disputed Historical Claims**:
  - Archaeological work at Kalkriese continues to refine the exact duration, terrain ramparts, and engagement spacing of ancient forest ambushes.
- **Reasonable Reconstruction Choices**:
  - Roadway flanked by dense wooded hills; forest canopy attenuates arrow volleys (`~30%` cover) and breaks cavalry speed while column formations face simultaneous multi-angle flank shocks.
- **Pure Game Abstractions**:
  - Multi-day running skirmishes are compressed into one cohesive tactical engagement.

---

## Sources and scope for V2

- **Cannae** — Polybius, *Histories* 3.107–117 and Livy, *History of Rome* 22.43–50. The writers describe the battle from different perspectives. The game uses a smaller population and a simplified map. The accounts do not establish the game's numeric parameters.
- **River crossing** — Arrian, *Anabasis of Alexander* 1.13–16 and Diodorus Siculus, *Library of History* 17.19–21. Compare their chronologies of the Granicus crossing. The in-game terrain is fictional.
- **Wooded valley** — Cassius Dio, *Roman History* 56.18–24. The scenario compresses a much longer sequence. Landscape and timing are uncertain.
- **Ridge fortress** — A composite game setting without a named historical site. No event is being reconstructed.
- **Clash of Empires** — A repeatable workload for measuring the engine. Army sizes and layouts serve the benchmark.
- **Norse and Roman** — A fictional exhibition of two different eras. The historical models and their animations are adaptations of open game art. See [sources and credits](../../ATTRIBUTIONS.md).

### V2.1 additions

- **Bronze Age · Two kingdoms** uses New Kingdom Egyptian and Hittite infantry. The two kingdoms fought at Kadesh in the 13th century BCE. Royal accounts reflect the interests of their patrons, and historians debate how to judge the outcome. See Trevor Bryce, *The Kingdom of the Hittites*, second edition (Oxford University Press, 2005), on Muwatalli II and Egyptian relations. Our 704 figures occupy an invented plain. Dress and standards take inspiration from Aristeia art. The scenario omits the chariot forces that feature prominently in accounts of Kadesh.
- **East Asia · Han exercise** imagines a practice match between Vermilion and Jade. The Han dynasty dates from 206 BCE to 220 CE with the Xin interruption. Compare Michael Loewe, *Everyday Life in Early Imperial China During the Han Period* (Batsford, 1968), and the historical overview in *The Cambridge History of China*, volume 1 (1986). Clothing and equipment differed across regions and centuries. No source documents these invented teams, uniforms, field or scores. The two teams share the same game roster.
- **Modern · Pulse arena** has no historical source or disputed event. Lumen and Cobalt are imaginary clubs. The costumes, wrist gestures and color effects were made for the game. Health, speed, range and timing come from abstract game rules. The preset represents no actual force, conflict or capability.

Across all presets, the selectable generals are game personalities. Their opening choices and occasional orders have no historical authority. The briefing compares roster health and describes the current setup. Its percentages have no predictive interpretation.

The built-in notes describe the original presets. Editing a preset can change its relationship to the sources. Saved user notes and custom scenarios are unverified.
