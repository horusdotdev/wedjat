/** A trusted local JavaScript body runs with all permissions of its invoking user.
 * Kept out of the web and peer modules. Never pass network input as source. */
export async function runScript(source: string, wedjat: unknown): Promise<unknown> {
  const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
  return new AsyncFunction("wedjat", '"use strict";\n' + source)(wedjat);
}
