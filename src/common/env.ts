/** Read an environment variable at call time. One image serves stacks that set different variables. */
export function env(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === "") throw new Error(`missing env ${name}`);
  return value;
}
