export type ReadEnvironment = (variable: string) => string | undefined;

export function createTokenReader(readEnvironment: ReadEnvironment) {
  return (variable: string): string => {
    const token = readEnvironment(variable);
    if (!token || Buffer.byteLength(token, "utf8") < 32) throw new Error(`${variable} is not configured`);
    return token;
  };
}
