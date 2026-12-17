/** Time types shared by coordination and telephony (types only, so telephony never imports coordination; spec §6.1). */
export interface Timer {
  cancel(): void;
}

/** Injected everywhere the coordinator needs time, so tests and SIM runs never wait on the wall clock. */
export interface Clock {
  now(): Date;
  /** Calls `fn` at `at` (immediately on the next tick if `at` has passed). */
  setTimer(at: Date, fn: () => void | Promise<void>): Timer;
}
