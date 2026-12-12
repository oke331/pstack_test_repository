---- MODULE Reaction ----
EXTENDS Naturals

Rounds == 5
VARIABLES phase, count, timer
vars == <<phase, count, timer>>

Init == phase = "idle" /\ count = 0 /\ timer = "off"

YouPressStart ==
  /\ phase \in {"idle", "finished"}
  /\ phase' = "waiting" /\ count' = 0 /\ timer' = "armed"

SignalShows ==
  /\ phase = "waiting" /\ timer = "armed"
  /\ phase' = "go" /\ timer' = "off" /\ UNCHANGED count

StaleTimerFires ==
  /\ phase # "waiting" /\ timer = "armed"
  /\ timer' = "off" /\ UNCHANGED <<phase, count>>

YouPressTooEarly ==
  /\ phase = "waiting"
  /\ phase' = "foul" /\ timer' = "off" /\ UNCHANGED count

YouPressOnSignal ==
  /\ phase = "go"
  /\ count' = count + 1
  /\ phase' = IF count + 1 = Rounds THEN "finished" ELSE "roundResult"
  /\ UNCHANGED timer

YouPressToContinue ==
  /\ phase \in {"roundResult", "foul"}
  /\ phase' = "waiting" /\ timer' = "armed" /\ UNCHANGED count

Next == YouPressStart \/ SignalShows \/ StaleTimerFires \/ YouPressTooEarly
        \/ YouPressOnSignal \/ YouPressToContinue

Spec == Init /\ [][Next]_vars

CountInRange == count \in 0..Rounds
FinishedExactlyAtFive == (phase = "finished") <=> (count = Rounds)
NoTimerOutsideWaiting == timer = "armed" => phase = "waiting"
FoulKeepsCount == [][phase' = "foul" => count' = count]_vars
====
