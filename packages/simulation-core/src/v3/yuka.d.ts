// Narrow declarations for the two MIT Yuka 0.7.8 exports used in the Worker.
declare module 'yuka' {
  export class GoalEvaluator<Owner> {
    constructor(bias?: number);
    calculateDesirability(owner: Owner): number;
    setGoal(owner: Owner): void;
  }
  export class Think<Owner> {
    constructor(owner: Owner);
    owner: Owner;
    addEvaluator(candidate: GoalEvaluator<Owner>): this;
    arbitrate(): void;
  }
}
