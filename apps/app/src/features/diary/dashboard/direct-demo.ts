/** The old bare ?demo QR link still opens registration. Only the explicit demo profile signs in. */
export function directDemoRequested(search: string): boolean {
  const params = new URLSearchParams(search);
  return params.get('profile') === 'diaries' && params.get('demo') === 'launch';
}

// Scoped to this document. A reload stays in the demo, a remount after logout stays signed out.
let taken = false;
export function takeDirectDemo(search: string): boolean {
  if (taken || !directDemoRequested(search)) return false;
  taken = true;
  return true;
}
