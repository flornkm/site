// Tries again after each wait, for loads that fail on a shaky connection.
export async function retry<T>(load: () => Promise<T>, waits = [500, 1500, 4000]): Promise<T> {
  try {
    return await load();
  } catch (error) {
    const [wait, ...rest] = waits;
    if (wait === undefined) throw error;
    await new Promise((resolve) => setTimeout(resolve, wait));
    return retry(load, rest);
  }
}
