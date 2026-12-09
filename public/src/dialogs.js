// Deciding whether a click on a <dialog> was really on the dimmed backdrop. Checking
// `event.target === dialog` isn't enough: taps on the card's own padding, and the clicks some phones'
// native <select> pickers send, also target the dialog itself.

/** True only for a click with a real position outside the dialog's box. */
export function isOutsideClick(rect, { clientX, clientY }) {
  if (clientX === 0 && clientY === 0) return false; // keyboard or native picker: no real position
  return clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom;
}
