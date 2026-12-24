// A link may carry the password in its #fragment, which browsers never send to the server.
export function linkPassword(hash: string): string {
  const password = hash.slice(1);
  try {
    return decodeURIComponent(password);
  } catch {
    // A "%" that was typed as is.
    return password;
  }
}

// Takes the password out of the address bar once it's been tried, so it isn't in a
// screenshot or passed on with the link. Goes around the router's own replaceState, which
// would load the route again.
export function clearLinkPassword() {
  const { history, location } = window;
  if (!location.hash) return;
  History.prototype.replaceState.call(
    history,
    history.state,
    "",
    location.pathname + location.search,
  );
}
