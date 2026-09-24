import { MouseSensor, TouchSensor, useSensor, useSensors } from '@dnd-kit/core';

// See `MOBILE_SPEC.md` §3 ("Shared building blocks") and §5.4 ("Drag and drop"). `PointerSensor`
// captures the pointer on `pointerdown`, which starts a drag before a touch can tell a tap from the
// start of a scroll. `MouseSensor` (distance 2, the existing feel) + `TouchSensor` (delay 250ms,
// tolerance 8px) replace it in ItemsList, SidebarNav and SubtasksList (batch c wires this in).
export function useSortableSensors() {
  const mouseSensor = useSensor(MouseSensor, {
    activationConstraint: { distance: 2 }
  });

  const touchSensor = useSensor(TouchSensor, {
    activationConstraint: { delay: 250, tolerance: 8 }
  });

  return useSensors(mouseSensor, touchSensor);
}

export default useSortableSensors;
