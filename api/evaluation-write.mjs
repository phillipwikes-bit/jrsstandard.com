// Verify provider acceptance before reporting a record as saved.
export async function writeAccepted(url, options) {
  try {
    const response = await fetch(url, options);
    return response.ok === true;
  } catch {
    return false;
  }
}
