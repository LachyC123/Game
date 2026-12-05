// Small mutable simulation state that pure world functions may consult
// (player-driven mechanisms such as the dye-house sluice). Persisted by the save system.
export const SIM = {
  sluiceClosedUntil: -1, // world time until which the sluice board holds back the spill
  time: 0,
};
